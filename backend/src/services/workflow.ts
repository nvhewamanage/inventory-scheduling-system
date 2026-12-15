/**
 * The counting rules. Every change to a stock count, assignment, count, recount,
 * difference or approval goes through this file, so the rules live in one place.
 */
import { PoolConnection } from 'mysql2/promise';
import { exec, inList, one, q, tx } from '../db/pool';
import { AuthUser, assertLocation } from '../middleware/auth';
import { audit, notify, usersWithPermission } from '../utils/audit';
import { getConfig, isMatch } from '../utils/config';
import { badRequest, conflict, forbidden, notFound } from '../utils/http';
import { compareWalk, isNoCode } from '../utils/walkOrder';

type Actor = AuthUser;
const OPEN_SESSION = ['DRAFT', 'ACTIVE', 'REVIEW'];
const pad = (n: number, w = 4) => String(n).padStart(w, '0');

async function lockSession(conn: PoolConnection, sessionId: number, user?: Actor) {
  const s = await one<any>('SELECT * FROM stock_count_sessions WHERE session_id = ? FOR UPDATE', [sessionId], conn);
  if (!s) throw notFound('Session');
  if (user) assertLocation(user, s.location_id);
  return s;
}

function assertOpen(s: any) {
  if (!OPEN_SESSION.includes(s.status)) throw conflict(`Session is ${s.status.toLowerCase()} and can no longer be changed`);
}

/** Work out whether the count is DRAFT, ACTIVE or REVIEW from what is going on inside it. */
export async function refreshSessionStatus(conn: PoolConnection, sessionId: number) {
  const s = await one<any>('SELECT status, started_at FROM stock_count_sessions WHERE session_id = ?', [sessionId], conn);
  if (!s || !OPEN_SESSION.includes(s.status)) return;
  const st = await one<any>(
    `SELECT
       (SELECT COUNT(*) FROM count_assignments WHERE session_id = ? AND status IN ('ACTIVE','OVERDUE','SCHEDULED')) AS live,
       (SELECT COUNT(*) FROM session_items WHERE session_id = ? AND item_status IN ('UNASSIGNED','ASSIGNED')) AS uncounted,
       (SELECT COUNT(*) FROM session_items WHERE session_id = ?) AS total`,
    [sessionId, sessionId, sessionId],
    conn,
  );
  let next = s.status;
  if (!s.started_at) next = 'DRAFT';
  else if (st.total > 0 && st.live === 0 && st.uncounted === 0) next = 'REVIEW';
  else next = 'ACTIVE';
  if (next !== s.status) await exec('UPDATE stock_count_sessions SET status = ? WHERE session_id = ?', [next, sessionId], conn);
}

/**
 * Number a stock count's materials in walking order: store by store, then Rack & Bin, then
 * material number, with unlocated ones last (see utils/walkOrder). Lists, count sheets, the
 * Counter app and "Divide evenly" all follow this number.
 */
export async function resequence(conn: PoolConnection, sessionId: number) {
  const rows = await q<any>(
    `SELECT si.session_item_id AS id, st.sloc_code AS sloc, sr.rack_bin AS rackBin, m.mat_code AS matCode, sr.sort_order AS sheetOrder
       FROM session_items si JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id
       JOIN stores st ON st.store_id = sr.store_id JOIN materials m ON m.material_id = sr.material_id
      WHERE si.session_id = ?`,
    [sessionId],
    conn,
  );
  rows.sort((a, b) => (a.sloc < b.sloc ? -1 : a.sloc > b.sloc ? 1 : 0) || compareWalk(a, b) || a.id - b.id);
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await exec(
      `UPDATE session_items SET seq_no = CASE session_item_id ${chunk.map(() => 'WHEN ? THEN ?').join(' ')} END
        WHERE session_item_id IN (${inList(chunk)})`,
      [...chunk.flatMap((r, j) => [r.id, i + j + 1]), ...chunk.map((r) => r.id)],
      conn,
    );
  }
  // Materials already given to Counters keep the same number, so the Counter app
  // and the printed sheet of an assignment list them in the same order.
  await exec(
    `UPDATE assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id
        SET ai.seq_no = si.seq_no WHERE si.session_id = ? AND ai.seq_no <> si.seq_no`,
    [sessionId],
    conn,
  );
}

/** At start-up: put open counts in walking order. Nothing changes for counts already in order. */
export async function resequenceOpenSessions() {
  const open = await q<any>(`SELECT session_id FROM stock_count_sessions WHERE status IN ('DRAFT','ACTIVE','REVIEW')`);
  for (const s of open) {
    await tx(async (conn) => {
      const locked = await lockSession(conn, s.session_id); // waits for any split or add in progress
      if (OPEN_SESSION.includes(locked.status)) await resequence(conn, s.session_id);
    });
  }
}

// --- Sessions ---
export interface SessionInput {
  name: string;
  locationId: number;
  storeIds: number[];
  notes?: string;
  scheduledStartAt?: Date | null;
  plannedEndAt?: Date | null;
  accountantId?: number | null;
  /** Take the whole material list of every selected store (records already in another open count are skipped). */
  includeAllMaterials?: boolean;
}

/**
 * The Accountant in charge has to be an active Accountant who is linked to the branch.
 */
async function assertAccountant(conn: PoolConnection, accountantId: number, locationId: number) {
  const a = await one<any>(
    `SELECT u.user_id, u.full_name, u.status, r.role_code FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = ?`,
    [accountantId],
    conn,
  );
  if (!a || a.role_code !== 'ACCOUNTANT') throw badRequest('The selected person is not an Accountant');
  if (a.status !== 'ACTIVE') throw badRequest(`${a.full_name}'s account is not active`);
  const branches = await q<any>('SELECT location_id FROM user_locations WHERE user_id = ?', [accountantId], conn);
  // An Accountant only sees their own branches, so one from another branch couldn't follow this count.
  if (!branches.some((b) => b.location_id === locationId)) {
    throw badRequest(`${a.full_name} does not work for this branch. Choose one of the branch's accountants.`);
  }
  return a;
}

function assertSchedule(start?: Date | null, end?: Date | null) {
  if (start && end && end <= start) throw badRequest('The planned end must be after the scheduled start');
}

export async function createSession(user: Actor, input: SessionInput) {
  assertLocation(user, input.locationId);
  assertSchedule(input.scheduledStartAt, input.plannedEndAt);
  return tx(async (conn) => {
    const accountant = input.accountantId ? await assertAccountant(conn, input.accountantId, input.locationId) : null;
    const stores = await q<any>(
      `SELECT store_id FROM stores WHERE location_id = ? AND store_id IN (${inList(input.storeIds)})`,
      [input.locationId, ...input.storeIds],
      conn,
    );
    if (stores.length !== input.storeIds.length) throw badRequest('All stores must belong to the selected location');
    const r = await exec(
      `INSERT INTO stock_count_sessions (session_code, session_name, location_id, notes, scheduled_start_at, planned_end_at, accountant_id, created_by)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)`,
      [input.name, input.locationId, input.notes ?? null, input.scheduledStartAt ?? null, input.plannedEndAt ?? null, input.accountantId ?? null, user.id],
      conn,
    );
    const code = `SC-${new Date().getFullYear()}-${pad(r.insertId)}`;
    await exec('UPDATE stock_count_sessions SET session_code = ? WHERE session_id = ?', [code, r.insertId], conn);
    await conn.query('INSERT INTO session_stores (session_id, store_id) VALUES ?', [input.storeIds.map((s) => [r.insertId, s])]);

    // Whole store lists: every active record of the selected stores, then numbered in walking order.
    let added = 0;
    let skipped = 0;
    if (input.includeAllMaterials) {
      const inStores = await one<any>(
        `SELECT COUNT(*) n FROM stock_records WHERE status = 'ACTIVE' AND store_id IN (${inList(input.storeIds)})`,
        input.storeIds,
        conn,
      );
      const ins = await exec(
        `INSERT INTO session_items (session_id, stock_record_id, seq_no, book_qty, unit_price, active_lock)
         SELECT ?, sr.stock_record_id, sr.sort_order, sr.book_balance, sr.unit_price, sr.stock_record_id
           FROM stock_records sr
           LEFT JOIN session_items lk ON lk.active_lock = sr.stock_record_id
          WHERE sr.status = 'ACTIVE' AND lk.session_item_id IS NULL AND sr.store_id IN (${inList(input.storeIds)})
          ORDER BY sr.store_id, sr.sort_order`,
        [r.insertId, ...input.storeIds],
        conn,
      );
      added = ins.affectedRows;
      skipped = Number(inStores.n) - added;
      if (!added) {
        throw conflict(Number(inStores.n)
          ? 'Every material in the selected store(s) is already in another open stock count. Close that count first or choose other stores.'
          : 'The selected store(s) have no active materials to count.');
      }
      await resequence(conn, r.insertId);
      await refreshSessionStatus(conn, r.insertId);
    }

    await audit(user, {
      action: 'SESSION_CREATE', entityType: 'session', entityId: r.insertId,
      summary: `Created session ${code} – ${input.name}${input.includeAllMaterials ? ` (${added} materials)` : ''}`,
      details: { scheduledStart: input.scheduledStartAt ?? null, plannedEnd: input.plannedEndAt ?? null, accountant: accountant?.full_name ?? null, materials: added, skippedInOtherCounts: skipped },
    }, conn);
    if (accountant && accountant.user_id !== user.id) {
      await notify([accountant.user_id], {
        type: 'SESSION_ASSIGNED', title: 'New material list to divide among Counters',
        message: `${code} – ${input.name}${added ? `: ${added} materials` : ''}${input.scheduledStartAt ? `, scheduled for ${input.scheduledStartAt.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. Choose the Counters to split the list.`,
        link: `/sessions/${r.insertId}?tab=assignments`,
      }, conn);
    }
    return { sessionId: r.insertId, sessionCode: code, added, skipped };
  });
}

/** Update name, notes, schedule and responsible Accountant of an open session. */
export async function updateSession(
  user: Actor,
  sessionId: number,
  input: { name: string; notes?: string | null; scheduledStartAt?: Date | null; plannedEndAt?: Date | null; accountantId?: number | null },
) {
  assertSchedule(input.scheduledStartAt, input.plannedEndAt);
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    const accountant = input.accountantId ? await assertAccountant(conn, input.accountantId, s.location_id) : null;
    await exec(
      'UPDATE stock_count_sessions SET session_name = ?, notes = ?, scheduled_start_at = ?, planned_end_at = ?, accountant_id = ? WHERE session_id = ?',
      [input.name, input.notes ?? null, input.scheduledStartAt ?? null, input.plannedEndAt ?? null, input.accountantId ?? null, sessionId],
      conn,
    );
    await audit(user, {
      action: 'SESSION_UPDATE', entityType: 'session', entityId: sessionId, summary: `Updated ${s.session_code}`,
      details: {
        from: { name: s.session_name, scheduledStart: s.scheduled_start_at, plannedEnd: s.planned_end_at, accountantId: s.accountant_id },
        to: { name: input.name, scheduledStart: input.scheduledStartAt ?? null, plannedEnd: input.plannedEndAt ?? null, accountantId: input.accountantId ?? null },
      },
    }, conn);
    if (accountant && accountant.user_id !== s.accountant_id && accountant.user_id !== user.id) {
      await notify([accountant.user_id], {
        type: 'SESSION_ASSIGNED', title: 'You are the accountant for a stock count',
        message: `${s.session_code} – ${input.name}.`, link: `/sessions/${sessionId}`,
      }, conn);
    }
  });
}

/** Add stock records to a session. Records already in another open session are rejected (listed as conflicts). */
export async function addSessionItems(user: Actor, sessionId: number, stockRecordIds: number[]) {
  if (!stockRecordIds.length) throw badRequest('Select at least one material');
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    const recs = await q<any>(
      `SELECT sr.stock_record_id, sr.sort_order, sr.book_balance, sr.unit_price, sr.status,
              m.mat_code, m.description, sr.rack_bin, si.session_item_id AS other_item, ses.session_code AS other_session, ses.session_id AS other_session_id
         FROM stock_records sr
         JOIN materials m ON m.material_id = sr.material_id
         JOIN session_stores ss ON ss.store_id = sr.store_id AND ss.session_id = ?
         LEFT JOIN session_items si ON si.active_lock = sr.stock_record_id
         LEFT JOIN stock_count_sessions ses ON ses.session_id = si.session_id
        WHERE sr.stock_record_id IN (${inList(stockRecordIds)})`,
      [sessionId, ...stockRecordIds],
      conn,
    );
    if (recs.length !== new Set(stockRecordIds).size) throw badRequest("Some materials do not belong to this session's stores");
    const conflicts = recs
      .filter((r) => r.other_item && r.other_session_id !== sessionId)
      .map((r) => ({ stockRecordId: r.stock_record_id, matCode: r.mat_code, rackBin: r.rack_bin, session: r.other_session }));
    // Inactive records aren't counted (planning a count skips them too). Only new ones matter:
    // a material already in this or another count is skipped or reported as before.
    const fresh = recs.filter((r) => !r.other_item);
    const inactive = fresh.filter((r) => r.status !== 'ACTIVE');
    if (inactive.length) {
      const names = inactive.map((r) => (isNoCode(r.mat_code) ? r.description : r.mat_code)).join(', ');
      throw badRequest(`${names} ${inactive.length === 1 ? 'is' : 'are'} inactive and can't be counted`);
    }
    if (fresh.length) {
      await conn.query(
        'INSERT INTO session_items (session_id, stock_record_id, seq_no, book_qty, unit_price, active_lock) VALUES ?',
        [fresh.map((r) => [sessionId, r.stock_record_id, r.sort_order, r.book_balance, r.unit_price, r.stock_record_id])],
      );
      await audit(user, { action: 'SESSION_ITEMS_ADD', entityType: 'session', entityId: sessionId, summary: `Added ${fresh.length} materials to ${s.session_code}` }, conn);
      await resequence(conn, sessionId);
    }
    await refreshSessionStatus(conn, sessionId);
    return { added: fresh.length, skippedAlreadyInSession: recs.length - fresh.length - conflicts.length, conflicts };
  });
}

export async function removeSessionItems(user: Actor, sessionId: number, sessionItemIds: number[]) {
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    const items = await q<any>(
      `SELECT session_item_id, item_status FROM session_items WHERE session_id = ? AND session_item_id IN (${inList(sessionItemIds)})`,
      [sessionId, ...sessionItemIds],
      conn,
    );
    const blocked = items.filter((i) => i.item_status !== 'UNASSIGNED');
    if (blocked.length) throw conflict('Only unassigned materials can be removed from a session');
    await exec(`DELETE FROM session_items WHERE session_item_id IN (${inList(sessionItemIds)})`, sessionItemIds, conn);
    await audit(user, { action: 'SESSION_ITEMS_REMOVE', entityType: 'session', entityId: sessionId, summary: `Removed ${items.length} materials from ${s.session_code}` }, conn);
    await refreshSessionStatus(conn, sessionId);
    return { removed: items.length };
  });
}

export async function closeSession(user: Actor, sessionId: number) {
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    const cfg = await getConfig(conn);
    const st = await one<any>(
      `SELECT
        (SELECT COUNT(*) FROM count_assignments WHERE session_id = ? AND status IN ('SCHEDULED','ACTIVE','OVERDUE')) AS live,
        (SELECT COUNT(*) FROM session_items WHERE session_id = ? AND item_status NOT IN ('VERIFIED','ADJUSTED')) AS open_items,
        (SELECT COUNT(*) FROM session_items WHERE session_id = ? AND item_status = 'PENDING_APPROVAL') AS pending_approval,
        (SELECT COUNT(*) FROM session_items WHERE session_id = ?) AS total`,
      [sessionId, sessionId, sessionId, sessionId],
      conn,
    );
    if (st.live > 0) throw conflict(`${st.live} assignment(s) are still scheduled or in progress`);
    // Even when open items are allowed, a book balance change waiting for approval must be decided first:
    // approving it after the close would change the book balance of a closed count.
    if (st.pending_approval > 0) throw conflict(`${st.pending_approval} stock adjustment(s) are waiting for approval. Decide them before closing.`);
    if (cfg.close_requires_all_resolved && st.open_items > 0) {
      throw conflict(`${st.open_items} item(s) are not yet verified or resolved. Resolve them before closing the session.`);
    }
    // Recounts that were never given to a Counter are cancelled along with the count.
    await exec(
      `UPDATE recount_requests rr JOIN session_items si ON si.session_item_id = rr.session_item_id
          SET rr.status = 'CANCELLED' WHERE si.session_id = ? AND rr.status = 'PENDING'`,
      [sessionId],
      conn,
    );
    await exec(`UPDATE stock_count_sessions SET status = 'CLOSED', closed_at = NOW(), closed_by = ? WHERE session_id = ?`, [user.id, sessionId], conn);
    await exec('UPDATE session_items SET active_lock = NULL WHERE session_id = ?', [sessionId], conn);
    await audit(user, { action: 'SESSION_CLOSE', entityType: 'session', entityId: sessionId, summary: `Closed session ${s.session_code} (${st.total} items)` }, conn);
  });
}

export async function cancelSession(user: Actor, sessionId: number, reason: string) {
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    const pending = await one<any>(
      `SELECT COUNT(*) n FROM approvals a JOIN discrepancies d ON d.discrepancy_id = a.discrepancy_id
         JOIN session_items si ON si.session_item_id = d.session_item_id WHERE si.session_id = ? AND a.decision = 'PENDING'`,
      [sessionId],
      conn,
    );
    if (pending.n > 0) throw conflict('Session has stock adjustments awaiting approval');
    const counters = await q<any>(
      `SELECT DISTINCT counter_id FROM count_assignments WHERE session_id = ? AND status IN ('SCHEDULED','ACTIVE','OVERDUE')`,
      [sessionId],
      conn,
    );
    await exec(`UPDATE count_assignments SET status = 'CANCELLED' WHERE session_id = ? AND status IN ('SCHEDULED','ACTIVE','OVERDUE')`, [sessionId], conn);
    await exec(
      `UPDATE recount_requests rr JOIN session_items si ON si.session_item_id = rr.session_item_id
          SET rr.status = 'CANCELLED' WHERE si.session_id = ? AND rr.status IN ('PENDING','ASSIGNED')`,
      [sessionId],
      conn,
    );
    await exec(`UPDATE stock_count_sessions SET status = 'CANCELLED', closed_at = NOW(), closed_by = ?, notes = CONCAT(COALESCE(notes,''), ?) WHERE session_id = ?`,
      [user.id, `\n[Cancelled] ${reason}`, sessionId], conn);
    await exec('UPDATE session_items SET active_lock = NULL WHERE session_id = ?', [sessionId], conn);
    await notify(counters.map((c) => c.counter_id), { type: 'ASSIGNMENT_CANCELLED', title: 'Assignment cancelled', message: `Session ${s.session_code} was cancelled.` }, conn);
    await audit(user, { action: 'SESSION_CANCEL', entityType: 'session', entityId: sessionId, summary: `Cancelled session ${s.session_code}: ${reason}` }, conn);
  });
}

// --- Assignments ---
interface AssignmentInput {
  counterId: number;
  sessionItemIds: number[];
  startAt: Date;
  deadlineAt: Date;
  type: 'FIRST' | 'RECOUNT';
  title?: string;
}

async function assertCounter(conn: PoolConnection, counterId: number, startAt: Date) {
  const c = await one<any>(
    `SELECT u.user_id, u.username, u.status, r.role_code FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = ?`,
    [counterId],
    conn,
  );
  if (!c || c.role_code !== 'COUNTER') throw badRequest('Selected user is not a Counter');
  if (c.status !== 'ACTIVE') throw badRequest(`Counter ${c.username} is ${c.status.toLowerCase()}`);
  const cred = await one<any>(
    `SELECT valid_from, valid_until FROM counter_credentials WHERE user_id = ? AND status = 'ACTIVE' ORDER BY credential_id DESC LIMIT 1`,
    [counterId],
    conn,
  );
  if (!cred) throw badRequest(`Counter ${c.username} has no valid credentials. Issue or extend them first.`);
  if (cred.valid_until <= startAt) {
    throw badRequest(`Counter ${c.username}'s login expires ${cred.valid_until.toLocaleString()}, before this assignment starts`);
  }
  return c;
}

export async function activateAssignment(conn: PoolConnection, assignmentId: number, actor: Actor | null) {
  const a = await one<any>(
    `SELECT a.*, s.session_code, s.started_at FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id
      WHERE a.assignment_id = ? FOR UPDATE`,
    [assignmentId],
    conn,
  );
  if (!a || a.status !== 'SCHEDULED') return false;
  await exec(`UPDATE count_assignments SET status = 'ACTIVE', activated_at = NOW() WHERE assignment_id = ?`, [assignmentId], conn);
  if (!a.started_at) await exec('UPDATE stock_count_sessions SET started_at = NOW() WHERE session_id = ?', [a.session_id], conn);
  await refreshSessionStatus(conn, a.session_id);
  const n = await one<any>('SELECT COUNT(*) n FROM assignment_items WHERE assignment_id = ?', [assignmentId], conn);
  await notify([a.counter_id], {
    type: 'ASSIGNMENT_ACTIVE',
    title: a.assignment_type === 'RECOUNT' ? 'Recount ready to start' : 'Counting assignment started',
    message: `${a.assignment_code}: ${n.n} materials to count. Deadline ${a.deadline_at.toLocaleString()}.`,
    link: `/count/${assignmentId}`,
  }, conn);
  await audit(actor, { action: 'ASSIGNMENT_ACTIVATE', entityType: 'assignment', entityId: assignmentId, summary: `${a.assignment_code} activated${actor ? '' : ' by schedule'}` }, conn);
  return true;
}

function assertWindow(startAt: Date, deadlineAt: Date) {
  if (deadlineAt <= startAt) throw badRequest('Deadline must be after the start time');
  if (deadlineAt <= new Date()) throw badRequest('Deadline must be in the future');
}

export async function createAssignment(user: Actor, sessionId: number, input: AssignmentInput) {
  if (!input.sessionItemIds.length) throw badRequest('Select at least one material');
  assertWindow(input.startAt, input.deadlineAt);
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    return insertAssignment(conn, user, s, input);
  });
}

/**
 * Split all unassigned materials of a session evenly among the chosen Counters.
 * The list keeps its Rack & Bin order and is cut into consecutive blocks whose sizes
 * differ by at most one, so each Counter walks one continuous stretch of racks.
 */
export async function splitAssignments(user: Actor, sessionId: number, input: { counterIds: number[]; startAt: Date; deadlineAt: Date }) {
  const counterIds = [...new Set(input.counterIds)];
  if (!counterIds.length) throw badRequest('Choose at least one Counter');
  assertWindow(input.startAt, input.deadlineAt);
  return tx(async (conn) => {
    const s = await lockSession(conn, sessionId, user);
    assertOpen(s);
    await resequence(conn, sessionId); // in case the count was planned before walking order existed
    const items = await q<any>(
      `SELECT si.session_item_id FROM session_items si
         JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN stores st ON st.store_id = sr.store_id
        WHERE si.session_id = ? AND si.item_status = 'UNASSIGNED'
        ORDER BY st.sloc_code, si.seq_no, si.session_item_id`,
      [sessionId],
      conn,
    );
    if (!items.length) throw conflict('Every material in this stock count is already assigned');
    if (counterIds.length > items.length) throw badRequest(`Only ${items.length} material(s) are left — choose at most ${items.length} Counter(s)`);
    const base = Math.floor(items.length / counterIds.length);
    const extra = items.length % counterIds.length;
    const created: { assignmentId: number; assignmentCode: string; counterId: number; items: number }[] = [];
    let at = 0;
    for (const [i, counterId] of counterIds.entries()) {
      const size = base + (i < extra ? 1 : 0);
      const block = items.slice(at, at + size).map((x) => x.session_item_id);
      at += size;
      const r = await insertAssignment(conn, user, s, {
        counterId, sessionItemIds: block, startAt: input.startAt, deadlineAt: input.deadlineAt, type: 'FIRST',
        title: `Part ${i + 1} of ${counterIds.length}`,
      });
      created.push({ ...r, counterId, items: block.length });
    }
    return { total: items.length, assignments: created };
  });
}

async function insertAssignment(conn: PoolConnection, user: Actor, s: any, input: AssignmentInput) {
  const sessionId = s.session_id;
  {
    const counter = await assertCounter(conn, input.counterId, input.startAt);
    const ids = [...new Set(input.sessionItemIds)];
    const items = await q<any>(
      `SELECT session_item_id, seq_no, item_status FROM session_items
        WHERE session_id = ? AND session_item_id IN (${inList(ids)}) ORDER BY seq_no FOR UPDATE`,
      [sessionId, ...ids],
      conn,
    );
    if (items.length !== ids.length) throw badRequest('Some materials are not part of this session');

    let recountIds: number[] = [];
    if (input.type === 'FIRST') {
      const bad = items.filter((i) => i.item_status !== 'UNASSIGNED');
      if (bad.length) throw conflict(`${bad.length} selected material(s) are already assigned or counted`);
    } else {
      const bad = items.filter((i) => i.item_status !== 'RECOUNT');
      if (bad.length) throw conflict(`${bad.length} selected material(s) have no pending recount request`);
      // Rule: the original Counter may never recount an item they already counted.
      const own = await q<any>(
        `SELECT DISTINCT ce.session_item_id FROM count_entries ce WHERE ce.counter_id = ? AND ce.session_item_id IN (${inList(ids)})`,
        [input.counterId, ...ids],
        conn,
      );
      if (own.length) {
        throw conflict(`${counter.username} already counted ${own.length} of these materials and cannot recount them. Choose another Counter.`);
      }
      const rr = await q<any>(
        `SELECT recount_id FROM recount_requests WHERE status = 'PENDING' AND session_item_id IN (${inList(ids)})`,
        ids,
        conn,
      );
      recountIds = rr.map((r) => r.recount_id);
    }

    const r = await exec(
      `INSERT INTO count_assignments (assignment_code, session_id, counter_id, assignment_type, title, start_at, deadline_at, created_by)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)`,
      [sessionId, input.counterId, input.type, input.title ?? null, input.startAt, input.deadlineAt, user.id],
      conn,
    );
    const code = `${input.type === 'RECOUNT' ? 'RC' : 'AS'}-${pad(r.insertId, 5)}`;
    await exec('UPDATE count_assignments SET assignment_code = ? WHERE assignment_id = ?', [code, r.insertId], conn);
    await conn.query('INSERT INTO assignment_items (assignment_id, session_item_id, seq_no) VALUES ?', [
      items.map((i) => [r.insertId, i.session_item_id, i.seq_no]),
    ]);
    await exec(`UPDATE session_items SET item_status = 'ASSIGNED' WHERE session_item_id IN (${inList(ids)})`, ids, conn);
    if (recountIds.length) {
      await exec(`UPDATE recount_requests SET status = 'ASSIGNED', assignment_id = ? WHERE recount_id IN (${inList(recountIds)})`, [r.insertId, ...recountIds], conn);
    }
    await audit(user, {
      action: 'ASSIGNMENT_CREATE', entityType: 'assignment', entityId: r.insertId,
      summary: `${code}: ${items.length} materials → ${counter.username} (${s.session_code})`,
      details: { startAt: input.startAt, deadlineAt: input.deadlineAt, type: input.type },
    }, conn);

    if (input.startAt <= new Date()) {
      await activateAssignment(conn, r.insertId, user);
    } else {
      await notify([input.counterId], {
        type: 'ASSIGNMENT_SCHEDULED', title: 'New assignment scheduled',
        message: `${code}: ${items.length} materials. Starts ${input.startAt.toLocaleString()}, due ${input.deadlineAt.toLocaleString()}.`,
        link: '/count',
      }, conn);
    }
    return { assignmentId: r.insertId, assignmentCode: code };
  }
}

export async function updateAssignment(user: Actor, assignmentId: number, input: { startAt?: Date; deadlineAt?: Date; counterId?: number }) {
  return tx(async (conn) => {
    const a = await one<any>('SELECT * FROM count_assignments WHERE assignment_id = ? FOR UPDATE', [assignmentId], conn);
    if (!a) throw notFound('Assignment');
    const s = await lockSession(conn, a.session_id, user);
    assertOpen(s);
    if (['SUBMITTED', 'CANCELLED'].includes(a.status)) throw conflict(`Assignment is ${a.status.toLowerCase()}`);
    const startAt = input.startAt ?? a.start_at;
    const deadlineAt = input.deadlineAt ?? a.deadline_at;
    if (a.status !== 'SCHEDULED' && (input.startAt || input.counterId)) {
      throw conflict('Only the deadline can be changed once an assignment has started');
    }
    if (deadlineAt <= startAt) throw badRequest('Deadline must be after the start time');
    if (deadlineAt <= new Date()) throw badRequest('Deadline must be in the future');
    const counterId = input.counterId ?? a.counter_id;
    if (input.counterId && input.counterId !== a.counter_id) {
      await assertCounter(conn, input.counterId, startAt);
      if (a.assignment_type === 'RECOUNT') {
        const own = await one<any>(
          `SELECT COUNT(*) n FROM count_entries ce JOIN assignment_items ai ON ai.session_item_id = ce.session_item_id
            WHERE ai.assignment_id = ? AND ce.counter_id = ?`,
          [assignmentId, input.counterId],
          conn,
        );
        if (own.n > 0) throw conflict('That Counter already counted some of these materials and cannot recount them');
      }
    }
    let status = a.status;
    if (status === 'OVERDUE' && deadlineAt > new Date()) status = 'ACTIVE';
    await exec(
      `UPDATE count_assignments SET start_at = ?, deadline_at = ?, counter_id = ?, status = ?, reminder_sent_at = NULL WHERE assignment_id = ?`,
      [startAt, deadlineAt, counterId, status, assignmentId],
      conn,
    );
    await audit(user, {
      action: 'ASSIGNMENT_UPDATE', entityType: 'assignment', entityId: assignmentId,
      summary: `${a.assignment_code} updated`,
      details: { from: { startAt: a.start_at, deadlineAt: a.deadline_at, counterId: a.counter_id }, to: { startAt, deadlineAt, counterId } },
    }, conn);
    await notify([counterId], { type: 'ASSIGNMENT_UPDATED', title: 'Assignment updated', message: `${a.assignment_code} now due ${deadlineAt.toLocaleString()}.`, link: '/count' }, conn);
    if (status === 'SCHEDULED' && startAt <= new Date()) await activateAssignment(conn, assignmentId, user);
    await refreshSessionStatus(conn, a.session_id);
  });
}

export async function cancelAssignment(user: Actor, assignmentId: number, reason: string) {
  return tx(async (conn) => {
    const a = await one<any>('SELECT * FROM count_assignments WHERE assignment_id = ? FOR UPDATE', [assignmentId], conn);
    if (!a) throw notFound('Assignment');
    await lockSession(conn, a.session_id, user);
    if (['SUBMITTED', 'CANCELLED'].includes(a.status)) throw conflict(`Assignment is already ${a.status.toLowerCase()}`);
    await exec(`UPDATE count_assignments SET status = 'CANCELLED' WHERE assignment_id = ?`, [assignmentId], conn);
    const back = a.assignment_type === 'RECOUNT' ? 'RECOUNT' : 'UNASSIGNED';
    await exec(
      `UPDATE session_items si JOIN assignment_items ai ON ai.session_item_id = si.session_item_id
          SET si.item_status = ? WHERE ai.assignment_id = ? AND si.item_status = 'ASSIGNED'`,
      [back, assignmentId],
      conn,
    );
    if (a.assignment_type === 'RECOUNT') {
      await exec(`UPDATE recount_requests SET status = 'PENDING', assignment_id = NULL WHERE assignment_id = ? AND status = 'ASSIGNED'`, [assignmentId], conn);
    }
    await notify([a.counter_id], { type: 'ASSIGNMENT_CANCELLED', title: 'Assignment cancelled', message: `${a.assignment_code} was cancelled. ${reason}` }, conn);
    await audit(user, { action: 'ASSIGNMENT_CANCEL', entityType: 'assignment', entityId: assignmentId, summary: `${a.assignment_code} cancelled: ${reason}` }, conn);
    await refreshSessionStatus(conn, a.session_id);
  });
}

export async function activateNow(user: Actor, assignmentId: number) {
  return tx(async (conn) => {
    const a = await one<any>('SELECT * FROM count_assignments WHERE assignment_id = ?', [assignmentId], conn);
    if (!a) throw notFound('Assignment');
    await lockSession(conn, a.session_id, user);
    if (a.status !== 'SCHEDULED') throw conflict('Only scheduled assignments can be activated');
    await exec('UPDATE count_assignments SET start_at = LEAST(start_at, NOW()) WHERE assignment_id = ?', [assignmentId], conn);
    await activateAssignment(conn, assignmentId, user);
  });
}

// --- Counting (Counter) ---
async function counterAssignment(conn: PoolConnection, counter: Actor, assignmentId: number) {
  const a = await one<any>('SELECT * FROM count_assignments WHERE assignment_id = ? FOR UPDATE', [assignmentId], conn);
  if (!a || a.counter_id !== counter.id) throw notFound('Assignment');
  if (a.status === 'SCHEDULED') throw conflict(`This assignment starts at ${a.start_at.toLocaleString()}`);
  if (a.status === 'SUBMITTED') throw conflict('This assignment has already been submitted');
  if (a.status === 'CANCELLED') throw conflict('This assignment was cancelled');
  if (a.status === 'OVERDUE' || a.deadline_at <= new Date()) {
    throw conflict('The deadline has passed. Ask Finance to extend the deadline.');
  }
  return a;
}

export async function saveDraftCount(counter: Actor, assignmentId: number, sessionItemId: number, qty: number | null, note?: string | null) {
  if (qty !== null && (qty < 0 || !isFinite(qty))) throw badRequest('Quantity must be zero or more');
  return tx(async (conn) => {
    await counterAssignment(conn, counter, assignmentId);
    const r = await exec(
      `UPDATE assignment_items SET draft_qty = ?, issue_note = ?, counted_at = IF(? IS NULL, NULL, NOW())
        WHERE assignment_id = ? AND session_item_id = ?`,
      [qty, note ?? null, qty, assignmentId, sessionItemId],
      conn,
    );
    if (!r.affectedRows) throw notFound('Material in this assignment');
  });
}

export async function submitAssignment(counter: Actor, assignmentId: number) {
  return tx(async (conn) => {
    const a = await counterAssignment(conn, counter, assignmentId);
    const cfg = await getConfig(conn);
    const items = await q<any>(
      `SELECT ai.session_item_id, ai.draft_qty, ai.issue_note, si.book_qty, si.unit_price, si.attempts, si.item_status
         FROM assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id
        WHERE ai.assignment_id = ? ORDER BY ai.seq_no FOR UPDATE`,
      [assignmentId],
      conn,
    );
    const missing = items.filter((i) => i.draft_qty === null);
    if (missing.length) throw conflict(`${missing.length} material(s) have no count yet`);

    let matched = 0;
    let discrepancies = 0;
    for (const it of items) {
      if (it.item_status !== 'ASSIGNED') continue; // item was cancelled/reassigned meanwhile
      const attempt = it.attempts + 1;
      const counted = Number(it.draft_qty);
      await exec(
        `INSERT INTO count_entries (session_item_id, assignment_id, counter_id, attempt_no, counted_qty, book_qty, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [it.session_item_id, assignmentId, counter.id, attempt, counted, it.book_qty, it.issue_note],
        conn,
      );
      const match = isMatch(Number(it.book_qty), counted, cfg.variance_tolerance_pct);
      const disc = await one<any>('SELECT discrepancy_id FROM discrepancies WHERE session_item_id = ?', [it.session_item_id], conn);
      if (match) {
        matched++;
        await exec(`UPDATE session_items SET item_status = 'COUNTED', attempts = ?, final_qty = ? WHERE session_item_id = ?`, [attempt, counted, it.session_item_id], conn);
        if (disc) {
          await exec(
            `UPDATE discrepancies SET counted_qty = ?, status = 'RESOLVED', resolution = 'MATCHED_ON_RECOUNT',
                    resolution_note = ?, resolved_at = NOW() WHERE discrepancy_id = ?`,
            [counted, `Attempt ${attempt} matched the book balance`, disc.discrepancy_id],
            conn,
          );
        }
      } else {
        discrepancies++;
        await exec(`UPDATE session_items SET item_status = 'DISCREPANCY', attempts = ?, final_qty = ? WHERE session_item_id = ?`, [attempt, counted, it.session_item_id], conn);
        if (disc) {
          await exec(`UPDATE discrepancies SET counted_qty = ?, status = 'OPEN' WHERE discrepancy_id = ?`, [counted, disc.discrepancy_id], conn);
        } else {
          await exec(
            'INSERT INTO discrepancies (session_item_id, book_qty, counted_qty, unit_price) VALUES (?, ?, ?, ?)',
            [it.session_item_id, it.book_qty, counted, it.unit_price],
            conn,
          );
        }
      }
      await exec(`UPDATE recount_requests SET status = 'COMPLETED', completed_at = NOW() WHERE session_item_id = ? AND assignment_id = ? AND status = 'ASSIGNED'`,
        [it.session_item_id, assignmentId], conn);
    }
    await exec(`UPDATE count_assignments SET status = 'SUBMITTED', submitted_at = NOW() WHERE assignment_id = ?`, [assignmentId], conn);
    await audit(counter, {
      action: 'COUNT_SUBMIT', entityType: 'assignment', entityId: assignmentId,
      summary: `${a.assignment_code} submitted: ${items.length} counts, ${discrepancies} discrepancies`,
      details: { matched, discrepancies },
    }, conn);
    const s = await one<any>('SELECT location_id, session_code FROM stock_count_sessions WHERE session_id = ?', [a.session_id], conn);
    // the preparer always hears about it; reviewers see it on their queue
    await notify([a.created_by], {
      type: 'COUNT_SUBMITTED', title: 'Counts submitted for review',
      message: `${counter.username} submitted ${a.assignment_code} (${s.session_code}): ${matched} matched, ${discrepancies} discrepancies.`,
      link: `/sessions/${a.session_id}?tab=review`,
    }, conn);
    await refreshSessionStatus(conn, a.session_id);
    return { matched, discrepancies };
  });
}

// --- Review ---
async function itemsWithSession(conn: PoolConnection, user: Actor, ids: number[]) {
  const items = await q<any>(
    `SELECT si.*, s.location_id, s.status AS session_status, s.session_code
       FROM session_items si JOIN stock_count_sessions s ON s.session_id = si.session_id
      WHERE si.session_item_id IN (${inList(ids)}) FOR UPDATE`,
    ids,
    conn,
  );
  if (items.length !== ids.length) throw notFound('Some items');
  for (const it of items) {
    assertLocation(user, it.location_id);
    assertOpen({ status: it.session_status });
  }
  return items;
}

export async function verifyItems(user: Actor, sessionItemIds: number[]) {
  return tx(async (conn) => {
    const items = await itemsWithSession(conn, user, sessionItemIds);
    const bad = items.filter((i) => i.item_status !== 'COUNTED');
    if (bad.length) throw conflict(`${bad.length} item(s) are not in a verifiable state (only matched counts can be verified)`);
    await exec(
      `UPDATE session_items SET item_status = 'VERIFIED', verified_by = ?, verified_at = NOW() WHERE session_item_id IN (${inList(sessionItemIds)})`,
      [user.id, ...sessionItemIds],
      conn,
    );
    await audit(user, { action: 'COUNT_VERIFY', entityType: 'session', entityId: items[0].session_id, summary: `Verified ${items.length} counts in ${items[0].session_code}`, details: { sessionItemIds } }, conn);
    for (const sid of new Set(items.map((i) => i.session_id))) await refreshSessionStatus(conn, sid);
    return { verified: items.length };
  });
}

export async function requestRecount(user: Actor, sessionItemIds: number[], reason: string) {
  return tx(async (conn) => {
    const cfg = await getConfig(conn);
    const items = await itemsWithSession(conn, user, sessionItemIds);
    const bad = items.filter((i) => !['COUNTED', 'DISCREPANCY'].includes(i.item_status));
    if (bad.length) throw conflict(`${bad.length} item(s) cannot be recounted in their current state`);
    const maxed = items.filter((i) => i.attempts >= cfg.max_count_attempts);
    if (maxed.length) {
      throw conflict(`${maxed.length} item(s) already reached the maximum of ${cfg.max_count_attempts} count attempts. Resolve the discrepancy instead.`);
    }
    await conn.query('INSERT INTO recount_requests (session_item_id, requested_by, reason) VALUES ?', [items.map((i) => [i.session_item_id, user.id, reason])]);
    await exec(`UPDATE session_items SET item_status = 'RECOUNT' WHERE session_item_id IN (${inList(sessionItemIds)})`, sessionItemIds, conn);
    await exec(`UPDATE discrepancies SET status = 'RECOUNT' WHERE session_item_id IN (${inList(sessionItemIds)}) AND status = 'OPEN'`, sessionItemIds, conn);
    await audit(user, { action: 'RECOUNT_REQUEST', entityType: 'session', entityId: items[0].session_id, summary: `Recount requested for ${items.length} item(s) in ${items[0].session_code}: ${reason}`, details: { sessionItemIds } }, conn);
    const managers = await usersWithPermission('assignment.manage', items[0].location_id, conn);
    await notify(managers.filter((m) => m !== user.id), {
      type: 'RECOUNT_REQUESTED', title: 'Recount requested',
      message: `${user.fullName} requested a recount of ${items.length} item(s) in ${items[0].session_code}.`,
      link: `/sessions/${items[0].session_id}?tab=recounts`,
    }, conn);
    for (const sid of new Set(items.map((i) => i.session_id))) await refreshSessionStatus(conn, sid);
    return { requested: items.length };
  });
}

export async function cancelRecount(user: Actor, recountId: number) {
  return tx(async (conn) => {
    const rr = await one<any>('SELECT * FROM recount_requests WHERE recount_id = ? FOR UPDATE', [recountId], conn);
    if (!rr) throw notFound('Recount request');
    if (rr.status !== 'PENDING') throw conflict('Only pending (unassigned) recounts can be withdrawn');
    const [it] = await itemsWithSession(conn, user, [rr.session_item_id]);
    const disc = await one<any>('SELECT discrepancy_id FROM discrepancies WHERE session_item_id = ? AND status = ?', [rr.session_item_id, 'RECOUNT'], conn);
    await exec(`UPDATE recount_requests SET status = 'CANCELLED' WHERE recount_id = ?`, [recountId], conn);
    await exec('UPDATE session_items SET item_status = ? WHERE session_item_id = ?', [disc ? 'DISCREPANCY' : 'COUNTED', rr.session_item_id], conn);
    if (disc) await exec(`UPDATE discrepancies SET status = 'OPEN' WHERE discrepancy_id = ?`, [disc.discrepancy_id], conn);
    await audit(user, { action: 'RECOUNT_CANCEL', entityType: 'recount', entityId: recountId, summary: `Withdrew recount request #${recountId} (${it.session_code})` }, conn);
    await refreshSessionStatus(conn, it.session_id);
  });
}

export async function resolveDiscrepancy(
  user: Actor,
  discrepancyId: number,
  input: { resolution: 'ACCEPT_BOOK' | 'PROPOSE_ADJUSTMENT'; note: string; proposedQty?: number },
) {
  return tx(async (conn) => {
    const d = await one<any>('SELECT * FROM discrepancies WHERE discrepancy_id = ? FOR UPDATE', [discrepancyId], conn);
    if (!d) throw notFound('Discrepancy');
    const [it] = await itemsWithSession(conn, user, [d.session_item_id]);
    if (d.status !== 'OPEN') throw conflict(`Discrepancy is ${d.status.toLowerCase().replace('_', ' ')}; only open discrepancies can be resolved`);

    if (input.resolution === 'ACCEPT_BOOK') {
      await exec(
        `UPDATE discrepancies SET status = 'RESOLVED', resolution = 'ACCEPT_BOOK', resolution_note = ?, resolved_by = ?, resolved_at = NOW() WHERE discrepancy_id = ?`,
        [input.note, user.id, discrepancyId],
        conn,
      );
      await exec(`UPDATE session_items SET item_status = 'VERIFIED', final_qty = book_qty, verified_by = ?, verified_at = NOW() WHERE session_item_id = ?`, [user.id, it.session_item_id], conn);
      await audit(user, { action: 'DISCREPANCY_RESOLVE', entityType: 'discrepancy', entityId: discrepancyId, summary: `Discrepancy #${discrepancyId} closed – book balance accepted`, details: { note: input.note } }, conn);
    } else {
      const proposed = input.proposedQty ?? Number(d.counted_qty);
      if (proposed < 0) throw badRequest('Proposed quantity cannot be negative');
      const sr = await one<any>('SELECT book_balance FROM stock_records WHERE stock_record_id = ?', [it.stock_record_id], conn);
      const r = await exec(
        `INSERT INTO approvals (discrepancy_id, location_id, previous_qty, proposed_qty, justification, requested_by) VALUES (?, ?, ?, ?, ?, ?)`,
        [discrepancyId, it.location_id, sr.book_balance, proposed, input.note, user.id],
        conn,
      );
      await exec(`UPDATE discrepancies SET status = 'PENDING_APPROVAL' WHERE discrepancy_id = ?`, [discrepancyId], conn);
      await exec(`UPDATE session_items SET item_status = 'PENDING_APPROVAL' WHERE session_item_id = ?`, [it.session_item_id], conn);
      await audit(user, {
        action: 'ADJUSTMENT_PROPOSE', entityType: 'approval', entityId: r.insertId,
        summary: `Stock adjustment proposed for discrepancy #${discrepancyId}: ${sr.book_balance} → ${proposed}`,
        details: { note: input.note },
      }, conn);
      const approvers = await usersWithPermission('adjustment.approve', it.location_id, conn);
      await notify(approvers.filter((a) => a !== user.id), {
        type: 'APPROVAL_REQUIRED', title: 'Stock adjustment awaiting your approval',
        message: `${it.session_code}: adjust book balance ${sr.book_balance} → ${proposed}.`,
        link: '/approvals',
      }, conn);
    }
    await refreshSessionStatus(conn, it.session_id);
  });
}

export async function decideApproval(user: Actor, approvalId: number, decision: 'APPROVED' | 'REJECTED', remarks?: string) {
  return tx(async (conn) => {
    const a = await one<any>('SELECT * FROM approvals WHERE approval_id = ? FOR UPDATE', [approvalId], conn);
    if (!a) throw notFound('Approval');
    assertLocation(user, a.location_id);
    if (a.decision !== 'PENDING') throw conflict('This request has already been decided');
    if (a.requested_by === user.id) throw forbidden('You cannot approve an adjustment you proposed (separation of duties)');
    if (decision === 'REJECTED' && !remarks) throw badRequest('Please give a reason for rejecting');
    const d = await one<any>('SELECT * FROM discrepancies WHERE discrepancy_id = ? FOR UPDATE', [a.discrepancy_id], conn);
    const si = await one<any>('SELECT * FROM session_items WHERE session_item_id = ?', [d.session_item_id], conn);
    // A closed or cancelled count can't change book balances any more.
    assertOpen(await one<any>('SELECT status FROM stock_count_sessions WHERE session_id = ?', [si.session_id], conn));

    await exec(`UPDATE approvals SET decision = ?, decided_by = ?, decided_at = NOW(), remarks = ? WHERE approval_id = ?`, [decision, user.id, remarks ?? null, approvalId], conn);
    if (decision === 'APPROVED') {
      await exec('UPDATE stock_records SET book_balance = ? WHERE stock_record_id = ?', [a.proposed_qty, si.stock_record_id], conn);
      await exec(
        `UPDATE discrepancies SET status = 'RESOLVED', resolution = 'ADJUSTED', resolution_note = ?, resolved_by = ?, resolved_at = NOW() WHERE discrepancy_id = ?`,
        [`Adjusted ${a.previous_qty} → ${a.proposed_qty}. ${a.justification}`, user.id, d.discrepancy_id],
        conn,
      );
      await exec(`UPDATE session_items SET item_status = 'ADJUSTED', final_qty = ?, verified_by = ?, verified_at = NOW() WHERE session_item_id = ?`, [a.proposed_qty, user.id, si.session_item_id], conn);
    } else {
      await exec(`UPDATE discrepancies SET status = 'OPEN' WHERE discrepancy_id = ?`, [d.discrepancy_id], conn);
      await exec(`UPDATE session_items SET item_status = 'DISCREPANCY' WHERE session_item_id = ?`, [si.session_item_id], conn);
    }
    await audit(user, {
      action: decision === 'APPROVED' ? 'ADJUSTMENT_APPROVE' : 'ADJUSTMENT_REJECT', entityType: 'approval', entityId: approvalId,
      summary: `Stock adjustment #${approvalId} ${decision.toLowerCase()} (${a.previous_qty} → ${a.proposed_qty})`,
      details: { remarks },
    }, conn);
    await notify([a.requested_by], {
      type: 'APPROVAL_DECIDED', title: `Adjustment ${decision.toLowerCase()}`,
      message: `Adjustment #${approvalId} (${a.previous_qty} → ${a.proposed_qty}) was ${decision.toLowerCase()} by ${user.fullName}.${remarks ? ' ' + remarks : ''}`,
      link: `/discrepancies?id=${d.discrepancy_id}`,
    }, conn);
    await refreshSessionStatus(conn, si.session_id);
  });
}
