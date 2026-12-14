import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db/pool';
import { assertLocation, requirePerm, scopeSql } from '../middleware/auth';
import { audit } from '../utils/audit';
import { getConfig } from '../utils/config';
import { badRequest, notFound, paging, parse, str } from '../utils/http';
import { MATERIAL_PDF_COLUMNS, materialPdfRows, materialSheetXlsx, SheetRow, tablePdf } from '../utils/sheets';
import * as wf from '../services/workflow';

const r = Router();
const ids = z.array(z.number().int().positive()).min(1).max(5000);

async function loadSession(req: any, id: number) {
  const s = await one<any>(
    `SELECT s.session_id AS id, s.session_code AS code, s.session_name AS name, s.status, s.notes, s.location_id AS locationId,
            l.location_code AS locationCode, l.location_name AS locationName, l.location_type AS locationType,
            s.created_at AS createdAt, s.started_at AS startedAt, s.closed_at AS closedAt,
            s.scheduled_start_at AS scheduledStartAt, s.planned_end_at AS plannedEndAt,
            s.accountant_id AS accountantId, au.full_name AS accountantName,
            cu.full_name AS createdBy, xu.full_name AS closedBy
       FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id
       JOIN users cu ON cu.user_id = s.created_by LEFT JOIN users xu ON xu.user_id = s.closed_by
       LEFT JOIN users au ON au.user_id = s.accountant_id
      WHERE s.session_id = ?`,
    [id],
  );
  if (!s) throw notFound('Session');
  assertLocation(req.user, s.locationId);
  return s;
}

const STATS = `
  COUNT(si.session_item_id) AS total,
  SUM(si.item_status = 'UNASSIGNED') AS unassigned,
  SUM(si.item_status = 'ASSIGNED') AS assigned,
  SUM(si.item_status = 'COUNTED') AS counted,
  SUM(si.item_status = 'DISCREPANCY') AS discrepancy,
  SUM(si.item_status = 'RECOUNT') AS recount,
  SUM(si.item_status = 'PENDING_APPROVAL') AS pendingApproval,
  SUM(si.item_status = 'VERIFIED') AS verified,
  SUM(si.item_status = 'ADJUSTED') AS adjusted,
  COALESCE(SUM(si.book_qty * si.unit_price),0) AS bookValue`;

const num = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? 0 : Number(v)]));

// ------------------------------------------------------------------ sessions
r.get('/sessions', requirePerm('session.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 's.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (str(req.query.status)) {
    const st = String(req.query.status).split(',');
    where += ` AND s.status IN (${st.map(() => '?').join(',')})`;
    params.push(...st);
  }
  if (req.query.locationId) { where += ' AND s.location_id = ?'; params.push(Number(req.query.locationId)); }
  if (str(req.query.q)) { where += ' AND (s.session_code LIKE ? OR s.session_name LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const rows = await q<any>(
    `SELECT s.session_id AS id, s.session_code AS code, s.session_name AS name, s.status, s.location_id AS locationId,
            l.location_code AS locationCode, l.location_name AS locationName, s.created_at AS createdAt, s.started_at AS startedAt,
            s.closed_at AS closedAt, u.full_name AS createdBy,
            s.scheduled_start_at AS scheduledStartAt, s.planned_end_at AS plannedEndAt, s.accountant_id AS accountantId,
            (SELECT full_name FROM users au WHERE au.user_id = s.accountant_id) AS accountantName,
            (SELECT GROUP_CONCAT(st.sloc_code ORDER BY st.sloc_code) FROM session_stores ss JOIN stores st ON st.store_id = ss.store_id WHERE ss.session_id = s.session_id) AS stores,
            (SELECT COUNT(*) FROM count_assignments a WHERE a.session_id = s.session_id AND a.status IN ('ACTIVE','SCHEDULED','OVERDUE')) AS liveAssignments,
            (SELECT COUNT(*) FROM count_assignments a WHERE a.session_id = s.session_id AND a.status = 'OVERDUE') AS overdueAssignments,
            ${STATS}
       FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id JOIN users u ON u.user_id = s.created_by
       LEFT JOIN session_items si ON si.session_id = s.session_id
      WHERE ${where}
      GROUP BY s.session_id ORDER BY FIELD(s.status,'ACTIVE','REVIEW','DRAFT','CLOSED','CANCELLED'), s.session_id DESC
      LIMIT 300`,
    params,
  );
  res.json(rows.map((x) => ({ ...x, ...num({ total: x.total, unassigned: x.unassigned, assigned: x.assigned, counted: x.counted, discrepancy: x.discrepancy, recount: x.recount, pendingApproval: x.pendingApproval, verified: x.verified, adjusted: x.adjusted, bookValue: x.bookValue }) })));
});

const scheduleFields = {
  scheduledStartAt: z.coerce.date().nullable().optional(),
  plannedEndAt: z.coerce.date().nullable().optional(),
  accountantId: z.number().int().positive().nullable().optional(),
};

r.post('/sessions', requirePerm('session.manage'), async (req, res) => {
  const b = parse(
    z.object({
      name: z.string().trim().min(3).max(150), locationId: z.number().int(), storeIds: ids, notes: z.string().max(2000).optional(),
      includeAllMaterials: z.boolean().optional(), ...scheduleFields,
    }),
    req.body,
  );
  res.status(201).json(await wf.createSession(req.user!, b));
});

/**
 * Accountants with their workload for a planned window. An Accountant is "busy" when
 * another open session they are responsible for overlaps [from, to].
 */
r.get('/accountants/availability', requirePerm('session.manage'), async (req, res) => {
  const from = str(req.query.from) ? new Date(String(req.query.from)) : new Date();
  const to = str(req.query.to) ? new Date(String(req.query.to)) : new Date(from.getTime() + 24 * 3600_000);
  const locationId = Number(req.query.locationId) || null;
  const accountants = await q<any>(
    `SELECT u.user_id AS id, u.full_name AS fullName, u.username, u.designation,
            (SELECT COUNT(*) FROM stock_count_sessions s WHERE s.accountant_id = u.user_id AND s.status IN ('DRAFT','ACTIVE','REVIEW')) AS openSessions,
            (SELECT GROUP_CONCAT(ul.location_id) FROM user_locations ul WHERE ul.user_id = u.user_id) AS branchIds
       FROM users u JOIN roles r ON r.role_id = u.role_id
      WHERE r.role_code = 'ACCOUNTANT' AND u.status = 'ACTIVE' ORDER BY u.full_name`,
  );
  // every open or planned count per accountant, so the planner can see when each one is busy
  const planned = await q<any>(
    `SELECT s.accountant_id AS accountantId, s.session_code AS code, s.session_name AS name, l.location_code AS locationCode,
            s.scheduled_start_at AS startAt, s.planned_end_at AS endAt, s.status
       FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id
      WHERE s.accountant_id IS NOT NULL AND s.status IN ('DRAFT','ACTIVE','REVIEW')
      ORDER BY COALESCE(s.scheduled_start_at, s.created_at)`,
  );
  const busy = await q<any>(
    `SELECT s.accountant_id AS accountantId, s.session_id AS id, s.session_code AS code, s.session_name AS name,
            s.scheduled_start_at AS scheduledStartAt, s.planned_end_at AS plannedEndAt, l.location_code AS locationCode
       FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id
      WHERE s.accountant_id IS NOT NULL AND s.status IN ('DRAFT','ACTIVE','REVIEW')
        AND COALESCE(s.scheduled_start_at, s.created_at) < ?
        AND COALESCE(s.planned_end_at, DATE_ADD(COALESCE(s.scheduled_start_at, s.created_at), INTERVAL 1 DAY)) > ?`,
    [to, from],
  );
  res.json(accountants.map((a) => {
    const conflicts = busy.filter((b) => b.accountantId === a.id);
    const branchIds: number[] = a.branchIds ? String(a.branchIds).split(',').map(Number) : [];
    return {
      ...a, branchIds, openSessions: Number(a.openSessions), available: conflicts.length === 0, conflicts,
      // works for this branch (linked to it); only these may be chosen for a count there
      forBranch: locationId ? branchIds.includes(locationId) : null,
      planned: planned.filter((p) => p.accountantId === a.id).slice(0, 5),
    };
  }));
});

r.get('/sessions/:id', requirePerm('session.view'), async (req, res) => {
  const id = Number(req.params.id);
  const s = await loadSession(req, id);
  const [stores, stats, assignments, disc, approvals] = await Promise.all([
    q(`SELECT st.store_id AS id, st.sloc_code AS sloc, st.store_name AS name FROM session_stores ss JOIN stores st ON st.store_id = ss.store_id WHERE ss.session_id = ?`, [id]),
    one<any>(`SELECT ${STATS} FROM session_items si WHERE si.session_id = ?`, [id]),
    q(`SELECT a.assignment_id AS id, a.assignment_code AS code, a.assignment_type AS type, a.title, a.status, a.start_at AS startAt, a.deadline_at AS deadlineAt,
              a.activated_at AS activatedAt, a.submitted_at AS submittedAt, a.counter_id AS counterId, u.username AS counterUsername, u.full_name AS counterName,
              cb.full_name AS createdBy,
              (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items,
              (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) AS drafted,
              (SELECT sr.rack_bin FROM assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id WHERE ai.assignment_id = a.assignment_id ORDER BY ai.seq_no LIMIT 1) AS rackFrom,
              (SELECT sr.rack_bin FROM assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id WHERE ai.assignment_id = a.assignment_id ORDER BY ai.seq_no DESC LIMIT 1) AS rackTo
         FROM count_assignments a JOIN users u ON u.user_id = a.counter_id JOIN users cb ON cb.user_id = a.created_by
        WHERE a.session_id = ? ORDER BY a.assignment_id DESC`, [id]),
    one<any>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(ABS(d.value_difference)),0) AS absValue, COALESCE(SUM(d.value_difference),0) AS netValue
         FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id WHERE si.session_id = ? AND d.status <> 'RESOLVED'`, [id]),
    one<any>(
      `SELECT COUNT(*) n FROM approvals a JOIN discrepancies d ON d.discrepancy_id = a.discrepancy_id
         JOIN session_items si ON si.session_item_id = d.session_item_id WHERE si.session_id = ? AND a.decision = 'PENDING'`, [id]),
  ]);
  const pendingRecounts = await one<any>(
    `SELECT COUNT(*) n FROM recount_requests rr JOIN session_items si ON si.session_item_id = rr.session_item_id WHERE si.session_id = ? AND rr.status = 'PENDING'`, [id]);
  res.json({
    ...s, stores, stats: num(stats), assignments,
    openDiscrepancies: { count: Number(disc.n), absValue: Number(disc.absValue), netValue: Number(disc.netValue) },
    pendingApprovals: Number(approvals.n), pendingRecounts: Number(pendingRecounts.n),
  });
});

r.put('/sessions/:id', requirePerm('session.manage'), async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(3).max(150), notes: z.string().max(2000).optional().nullable(), ...scheduleFields }), req.body);
  await wf.updateSession(req.user!, Number(req.params.id), b);
  res.json({ ok: true });
});

r.post('/sessions/:id/close', requirePerm('session.close'), async (req, res) => {
  await wf.closeSession(req.user!, Number(req.params.id));
  res.json({ ok: true });
});

r.post('/sessions/:id/cancel', requirePerm('session.close'), async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(3).max(255) }), req.body);
  await wf.cancelSession(req.user!, Number(req.params.id), b.reason);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ session items
const ITEM_COLS = `
  si.session_item_id AS id, si.stock_record_id AS stockRecordId, si.seq_no AS seqNo, si.item_status AS status, si.attempts,
  si.book_qty AS bookQty, si.unit_price AS unitPrice, si.final_qty AS finalQty, si.verified_at AS verifiedAt,
  sr.ser_no AS serNo, m.mat_code AS matCode, m.description, m.unit, l.location_code AS plant, st.sloc_code AS sloc,
  st.store_id AS storeId, sr.rack_bin AS rackBin,
  (SELECT counted_qty FROM count_entries ce WHERE ce.session_item_id = si.session_item_id AND ce.attempt_no = 1) AS count1,
  (SELECT counted_qty FROM count_entries ce WHERE ce.session_item_id = si.session_item_id AND ce.attempt_no = 2) AS count2,
  (SELECT counted_qty FROM count_entries ce WHERE ce.session_item_id = si.session_item_id AND ce.attempt_no = 3) AS count3,
  (SELECT u.username FROM count_entries ce JOIN users u ON u.user_id = ce.counter_id WHERE ce.session_item_id = si.session_item_id ORDER BY ce.attempt_no DESC LIMIT 1) AS lastCounter,
  (SELECT ce.remarks FROM count_entries ce WHERE ce.session_item_id = si.session_item_id ORDER BY ce.attempt_no DESC LIMIT 1) AS lastRemarks,
  (SELECT a.assignment_code FROM assignment_items ai JOIN count_assignments a ON a.assignment_id = ai.assignment_id
     WHERE ai.session_item_id = si.session_item_id AND a.status <> 'CANCELLED' ORDER BY a.assignment_id DESC LIMIT 1) AS assignmentCode,
  (SELECT u.username FROM assignment_items ai JOIN count_assignments a ON a.assignment_id = ai.assignment_id JOIN users u ON u.user_id = a.counter_id
     WHERE ai.session_item_id = si.session_item_id AND a.status <> 'CANCELLED' ORDER BY a.assignment_id DESC LIMIT 1) AS assignedTo,
  d.discrepancy_id AS discrepancyId, d.status AS discrepancyStatus, d.difference, d.value_difference AS valueDifference`;

const ITEM_FROM = `
  FROM session_items si
  JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id
  JOIN materials m ON m.material_id = sr.material_id
  JOIN stores st ON st.store_id = sr.store_id
  JOIN locations l ON l.location_id = st.location_id
  LEFT JOIN discrepancies d ON d.session_item_id = si.session_item_id`;

function itemFilter(sessionId: number, query: Record<string, unknown>) {
  let where = 'si.session_id = ?';
  const params: unknown[] = [sessionId];
  if (str(query.status)) {
    const st = String(query.status).split(',');
    where += ` AND si.item_status IN (${st.map(() => '?').join(',')})`;
    params.push(...st);
  }
  if (query.storeId) { where += ' AND sr.store_id = ?'; params.push(Number(query.storeId)); }
  if (str(query.rack)) { where += ' AND sr.rack_bin LIKE ?'; params.push(`${query.rack}%`); }
  if (str(query.q)) { where += ' AND (m.mat_code LIKE ? OR m.description LIKE ?)'; params.push(`%${query.q}%`, `%${query.q}%`); }
  return { where, params };
}

r.get('/sessions/:id/items', requirePerm('session.view'), async (req, res) => {
  const id = Number(req.params.id);
  await loadSession(req, id);
  const { where, params } = itemFilter(id, req.query);
  const { page, pageSize, offset } = paging(req.query, 200, 5000);
  const [rows, total] = await Promise.all([
    q(`SELECT ${ITEM_COLS} ${ITEM_FROM} WHERE ${where} ORDER BY st.sloc_code, si.seq_no, si.session_item_id LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    one<any>(`SELECT COUNT(*) n ${ITEM_FROM} WHERE ${where}`, params),
  ]);
  res.json({ rows, total: total.n, page, pageSize });
});

/** Stock records in the session's stores, flagged when already in this or another open count. */
r.get('/sessions/:id/candidates', requirePerm('session.manage'), async (req, res) => {
  const id = Number(req.params.id);
  await loadSession(req, id);
  let where = 'ss.session_id = ? AND sr.status = \'ACTIVE\'';
  const params: unknown[] = [id];
  if (req.query.storeId) { where += ' AND sr.store_id = ?'; params.push(Number(req.query.storeId)); }
  if (str(req.query.rack)) { where += ' AND sr.rack_bin LIKE ?'; params.push(`${req.query.rack}%`); }
  if (str(req.query.q)) { where += ' AND (m.mat_code LIKE ? OR m.description LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.available === '1') where += ' AND lk.session_item_id IS NULL';
  const { page, pageSize, offset } = paging(req.query, 500, 5000);
  const from = `FROM stock_records sr JOIN session_stores ss ON ss.store_id = sr.store_id
    JOIN materials m ON m.material_id = sr.material_id JOIN stores st ON st.store_id = sr.store_id
    LEFT JOIN session_items lk ON lk.active_lock = sr.stock_record_id
    LEFT JOIN stock_count_sessions lks ON lks.session_id = lk.session_id`;
  const [rows, total] = await Promise.all([
    q(`SELECT sr.stock_record_id AS id, sr.ser_no AS serNo, m.mat_code AS matCode, m.description, m.unit, st.sloc_code AS sloc,
              sr.rack_bin AS rackBin, sr.book_balance AS bookBalance, sr.sort_order AS sortOrder,
              lks.session_id AS lockedSessionId, lks.session_code AS lockedSessionCode
         ${from} WHERE ${where} ORDER BY st.sloc_code, sr.sort_order LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    one<any>(`SELECT COUNT(*) n, SUM(lk.session_item_id IS NULL) available ${from} WHERE ${where}`, params),
  ]);
  res.json({ rows, total: total.n, available: Number(total.available ?? 0), page, pageSize });
});

r.post('/sessions/:id/items', requirePerm('session.manage'), async (req, res) => {
  const b = parse(z.object({ stockRecordIds: z.array(z.number().int()).min(1).max(20000) }), req.body);
  res.json(await wf.addSessionItems(req.user!, Number(req.params.id), b.stockRecordIds));
});

r.post('/sessions/:id/items/remove', requirePerm('session.manage'), async (req, res) => {
  const b = parse(z.object({ sessionItemIds: ids }), req.body);
  res.json(await wf.removeSessionItems(req.user!, Number(req.params.id), b.sessionItemIds));
});

r.get('/session-items/:id/history', requirePerm('session.view'), async (req, res) => {
  const it = await one<any>(`SELECT ${ITEM_COLS}, s.location_id AS locationId, s.session_code AS sessionCode ${ITEM_FROM}
    JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE si.session_item_id = ?`, [req.params.id]);
  if (!it) throw notFound('Item');
  assertLocation(req.user!, it.locationId);
  const [counts, recounts, approvals] = await Promise.all([
    q(`SELECT ce.count_id AS id, ce.attempt_no AS attempt, ce.counted_qty AS countedQty, ce.book_qty AS bookQty, ce.short_qty AS shortQty,
              ce.remarks, ce.submitted_at AS submittedAt, u.username AS counter, u.full_name AS counterName, a.assignment_code AS assignmentCode
         FROM count_entries ce JOIN users u ON u.user_id = ce.counter_id JOIN count_assignments a ON a.assignment_id = ce.assignment_id
        WHERE ce.session_item_id = ? ORDER BY ce.attempt_no`, [req.params.id]),
    q(`SELECT rr.recount_id AS id, rr.reason, rr.status, rr.requested_at AS requestedAt, u.full_name AS requestedBy, a.assignment_code AS assignmentCode
         FROM recount_requests rr JOIN users u ON u.user_id = rr.requested_by LEFT JOIN count_assignments a ON a.assignment_id = rr.assignment_id
        WHERE rr.session_item_id = ? ORDER BY rr.recount_id`, [req.params.id]),
    q(`SELECT ap.approval_id AS id, ap.previous_qty AS previousQty, ap.proposed_qty AS proposedQty, ap.justification, ap.decision,
              ap.requested_at AS requestedAt, ap.decided_at AS decidedAt, ap.remarks, ru.full_name AS requestedBy, du.full_name AS decidedBy
         FROM approvals ap JOIN discrepancies d ON d.discrepancy_id = ap.discrepancy_id JOIN users ru ON ru.user_id = ap.requested_by
         LEFT JOIN users du ON du.user_id = ap.decided_by WHERE d.session_item_id = ? ORDER BY ap.approval_id`, [req.params.id]),
  ]);
  const disc = it.discrepancyId ? await one('SELECT * FROM discrepancies WHERE discrepancy_id = ?', [it.discrepancyId]) : null;
  res.json({ item: it, counts, recounts, approvals, discrepancy: disc });
});

// ------------------------------------------------------------------ count sheet (CPSTL layout)
r.get('/sessions/:id/sheet', requirePerm('session.view'), async (req, res) => {
  const id = Number(req.params.id);
  const s = await loadSession(req, id);
  const blank = req.query.blank === '1';
  const params: unknown[] = [id];
  let extra = '';
  if (req.query.assignmentId) {
    extra = ' AND si.session_item_id IN (SELECT session_item_id FROM assignment_items WHERE assignment_id = ?)';
    params.push(Number(req.query.assignmentId));
  }
  const rows = await q<any>(`SELECT ${ITEM_COLS} ${ITEM_FROM} WHERE si.session_id = ?${extra} ORDER BY st.sloc_code, si.seq_no`, params);
  const sheet: SheetRow[] = rows.map((x) => {
    const last = x.count3 ?? x.count2 ?? x.count1;
    return {
      serNo: x.serNo, matCode: x.matCode, description: x.description, unit: x.unit, plant: x.plant, sloc: x.sloc,
      rackBin: x.rackBin, bookBalance: Number(x.bookQty), unitPrice: Number(x.unitPrice),
      count1: blank ? null : x.count1, count2: blank ? null : (x.count3 ?? x.count2),
      short: blank || last === null ? null : Number(x.bookQty) - Number(last),
    };
  });
  // A Counter's sheet says which stretch of the store it covers, e.g. "AS-00016: 28-K-A-B → 30-K-B-C (45 items)".
  let part = '';
  if (req.query.assignmentId) {
    const a = await one<any>('SELECT assignment_code FROM count_assignments WHERE assignment_id = ? AND session_id = ?', [Number(req.query.assignmentId), id]);
    const located = sheet.filter((x) => x.rackBin);
    const range = located.length ? `${located[0].rackBin} → ${located[located.length - 1].rackBin}` : 'Unlocated only';
    const unlocated = sheet.length - located.length;
    part = ` · ${a?.assignment_code ?? 'Assignment'}: ${range} (${sheet.length} items${unlocated ? `, ${unlocated} unlocated` : ''})`;
  }
  const title = `Stock Count Sheet – ${s.code} ${s.name}${part}`;
  const subtitle = `${s.locationCode} ${s.locationName} · ${rows.length} items · status ${s.status}${blank ? ' · blank sheet for field use' : ''}`;
  await audit(req.user!, { action: 'SHEET_EXPORT', entityType: 'session', entityId: id, summary: `Exported count sheet for ${s.code} (${req.query.format ?? 'xlsx'})` }, undefined, req);
  const fname = `${s.code}_count_sheet`;
  const cfg = await getConfig();
  if (req.query.format === 'pdf') {
    const buf = await tablePdf({ org: cfg.organization_name, title, subtitle, columns: MATERIAL_PDF_COLUMNS, rows: materialPdfRows(sheet, blank && cfg.blind_count, true), signatures: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.pdf"`);
    return res.send(buf);
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}.xlsx"`);
  res.send(materialSheetXlsx(sheet, title, blank && cfg.blind_count, true));
});

// ------------------------------------------------------------------ assignments
const assignmentSchema = z.object({
  counterId: z.number().int(),
  sessionItemIds: ids,
  startAt: z.coerce.date(),
  deadlineAt: z.coerce.date(),
  type: z.enum(['FIRST', 'RECOUNT']).default('FIRST'),
  title: z.string().trim().max(150).optional(),
});

r.post('/sessions/:id/assignments', requirePerm('assignment.manage'), async (req, res) => {
  const b = parse(assignmentSchema, req.body);
  if (b.type === 'RECOUNT' && !req.user!.permissions.has('recount.manage')) throw badRequest('You may not assign recounts');
  res.status(201).json(await wf.createAssignment(req.user!, Number(req.params.id), b));
});

/** Divide every unassigned material evenly among the chosen Counters (one assignment each). */
r.post('/sessions/:id/assignments/split', requirePerm('assignment.manage'), async (req, res) => {
  const b = parse(
    z.object({ counterIds: z.array(z.number().int().positive()).min(1).max(100), startAt: z.coerce.date(), deadlineAt: z.coerce.date() }),
    req.body,
  );
  res.status(201).json(await wf.splitAssignments(req.user!, Number(req.params.id), b));
});

r.get('/assignments', requirePerm('session.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 's.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (str(req.query.status)) {
    const st = String(req.query.status).split(',');
    where += ` AND a.status IN (${st.map(() => '?').join(',')})`;
    params.push(...st);
  }
  if (req.query.sessionId) { where += ' AND a.session_id = ?'; params.push(Number(req.query.sessionId)); }
  if (req.query.counterId) { where += ' AND a.counter_id = ?'; params.push(Number(req.query.counterId)); }
  const rows = await q(
    `SELECT a.assignment_id AS id, a.assignment_code AS code, a.assignment_type AS type, a.status, a.start_at AS startAt, a.deadline_at AS deadlineAt,
            a.submitted_at AS submittedAt, s.session_id AS sessionId, s.session_code AS sessionCode, s.session_name AS sessionName,
            l.location_code AS locationCode, u.username AS counterUsername, u.full_name AS counterName,
            (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items,
            (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) AS drafted
       FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN locations l ON l.location_id = s.location_id
       JOIN users u ON u.user_id = a.counter_id
      WHERE ${where} ORDER BY FIELD(a.status,'OVERDUE','ACTIVE','SCHEDULED','SUBMITTED','CANCELLED'), a.deadline_at LIMIT 500`,
    params,
  );
  res.json(rows);
});

r.put('/assignments/:id', requirePerm('assignment.manage'), async (req, res) => {
  const b = parse(
    z.object({ startAt: z.coerce.date().optional(), deadlineAt: z.coerce.date().optional(), counterId: z.number().int().optional() }),
    req.body,
  );
  await wf.updateAssignment(req.user!, Number(req.params.id), b);
  res.json({ ok: true });
});

r.post('/assignments/:id/activate', requirePerm('assignment.manage'), async (req, res) => {
  await wf.activateNow(req.user!, Number(req.params.id));
  res.json({ ok: true });
});

r.post('/assignments/:id/cancel', requirePerm('assignment.manage'), async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(3).max(255) }), req.body);
  await wf.cancelAssignment(req.user!, Number(req.params.id), b.reason);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ review / recount / discrepancy / approvals
r.post('/review/verify', requirePerm('count.review'), async (req, res) => {
  const b = parse(z.object({ sessionItemIds: ids }), req.body);
  res.json(await wf.verifyItems(req.user!, b.sessionItemIds));
});

r.post('/recounts', requirePerm('recount.manage'), async (req, res) => {
  const b = parse(z.object({ sessionItemIds: ids, reason: z.string().trim().min(3).max(255) }), req.body);
  res.status(201).json(await wf.requestRecount(req.user!, b.sessionItemIds, b.reason));
});

r.post('/recounts/:id/cancel', requirePerm('recount.manage'), async (req, res) => {
  await wf.cancelRecount(req.user!, Number(req.params.id));
  res.json({ ok: true });
});

r.get('/recounts', requirePerm('session.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 's.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (str(req.query.status)) { where += ' AND rr.status = ?'; params.push(req.query.status); }
  if (req.query.sessionId) { where += ' AND s.session_id = ?'; params.push(Number(req.query.sessionId)); }
  const rows = await q(
    `SELECT rr.recount_id AS id, rr.session_item_id AS sessionItemId, rr.reason, rr.status, rr.requested_at AS requestedAt,
            u.full_name AS requestedBy, a.assignment_code AS assignmentCode, s.session_id AS sessionId, s.session_code AS sessionCode,
            m.mat_code AS matCode, m.description, sr.rack_bin AS rackBin, si.attempts, si.book_qty AS bookQty, si.final_qty AS lastCount,
            (SELECT GROUP_CONCAT(DISTINCT cu.username) FROM count_entries ce JOIN users cu ON cu.user_id = ce.counter_id WHERE ce.session_item_id = si.session_item_id) AS previousCounters
       FROM recount_requests rr JOIN session_items si ON si.session_item_id = rr.session_item_id
       JOIN stock_count_sessions s ON s.session_id = si.session_id JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id
       JOIN materials m ON m.material_id = sr.material_id JOIN users u ON u.user_id = rr.requested_by
       LEFT JOIN count_assignments a ON a.assignment_id = rr.assignment_id
      WHERE ${where} ORDER BY rr.status = 'PENDING' DESC, rr.recount_id DESC LIMIT 1000`,
    params,
  );
  res.json(rows);
});

r.get('/discrepancies', requirePerm('discrepancy.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 's.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (str(req.query.status)) {
    const st = String(req.query.status).split(',');
    where += ` AND d.status IN (${st.map(() => '?').join(',')})`;
    params.push(...st);
  }
  if (req.query.sessionId) { where += ' AND s.session_id = ?'; params.push(Number(req.query.sessionId)); }
  if (req.query.locationId) { where += ' AND s.location_id = ?'; params.push(Number(req.query.locationId)); }
  if (str(req.query.q)) { where += ' AND (m.mat_code LIKE ? OR m.description LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const rows = await q(
    `SELECT d.discrepancy_id AS id, d.session_item_id AS sessionItemId, d.book_qty AS bookQty, d.counted_qty AS countedQty, d.difference,
            d.unit_price AS unitPrice, d.value_difference AS valueDifference, d.status, d.resolution, d.resolution_note AS resolutionNote,
            d.created_at AS createdAt, d.resolved_at AS resolvedAt, ru.full_name AS resolvedBy,
            s.session_id AS sessionId, s.session_code AS sessionCode, s.status AS sessionStatus, l.location_code AS locationCode, l.location_name AS locationName,
            m.mat_code AS matCode, m.description, m.unit, st.sloc_code AS sloc, sr.rack_bin AS rackBin, si.attempts
       FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id
       JOIN stock_count_sessions s ON s.session_id = si.session_id JOIN locations l ON l.location_id = s.location_id
       JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
       JOIN stores st ON st.store_id = sr.store_id LEFT JOIN users ru ON ru.user_id = d.resolved_by
      WHERE ${where} ORDER BY FIELD(d.status,'OPEN','PENDING_APPROVAL','RECOUNT','RESOLVED'), ABS(d.value_difference) DESC LIMIT 2000`,
    params,
  );
  res.json(rows);
});

r.post('/discrepancies/:id/resolve', requirePerm('discrepancy.resolve'), async (req, res) => {
  const b = parse(
    z.object({
      resolution: z.enum(['ACCEPT_BOOK', 'PROPOSE_ADJUSTMENT']),
      note: z.string().trim().min(5, 'Explain the resolution (at least 5 characters)').max(500),
      proposedQty: z.number().min(0).optional(),
    }),
    req.body,
  );
  await wf.resolveDiscrepancy(req.user!, Number(req.params.id), b);
  res.json({ ok: true });
});

r.get('/approvals', requirePerm('adjustment.approve', 'discrepancy.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 'ap.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (str(req.query.decision)) { where += ' AND ap.decision = ?'; params.push(req.query.decision); }
  const rows = await q(
    `SELECT ap.approval_id AS id, ap.discrepancy_id AS discrepancyId, ap.previous_qty AS previousQty, ap.proposed_qty AS proposedQty,
            (ap.proposed_qty - ap.previous_qty) AS changeQty, ROUND((ap.proposed_qty - ap.previous_qty) * d.unit_price, 2) AS changeValue,
            ap.justification, ap.decision, ap.requested_at AS requestedAt, ap.decided_at AS decidedAt, ap.remarks,
            ru.full_name AS requestedBy, ap.requested_by AS requestedById, du.full_name AS decidedBy,
            l.location_code AS locationCode, l.location_name AS locationName, s.session_id AS sessionId, s.session_code AS sessionCode,
            si.session_item_id AS sessionItemId, m.mat_code AS matCode, m.description, m.unit, st.sloc_code AS sloc, sr.rack_bin AS rackBin, si.attempts, d.unit_price AS unitPrice
       FROM approvals ap JOIN discrepancies d ON d.discrepancy_id = ap.discrepancy_id
       JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id
       JOIN locations l ON l.location_id = ap.location_id JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id
       JOIN materials m ON m.material_id = sr.material_id JOIN stores st ON st.store_id = sr.store_id
       JOIN users ru ON ru.user_id = ap.requested_by LEFT JOIN users du ON du.user_id = ap.decided_by
      WHERE ${where} ORDER BY ap.decision = 'PENDING' DESC, ap.approval_id DESC LIMIT 1000`,
    params,
  );
  res.json(rows);
});

r.post('/approvals/:id/decide', requirePerm('adjustment.approve'), async (req, res) => {
  const b = parse(z.object({ decision: z.enum(['APPROVED', 'REJECTED']), remarks: z.string().trim().max(500).optional() }), req.body);
  await wf.decideApproval(req.user!, Number(req.params.id), b.decision, b.remarks);
  res.json({ ok: true });
});

export default r;
