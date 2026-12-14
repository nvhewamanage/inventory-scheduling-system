/**
 * Demo data: 3 plants, 1 depot still being set up, 5 stores, about 560 stock records,
 * staff for every role, some temporary Counters, and three stock counts (one closed,
 * one in progress, one draft). The counts are created through the real workflow code,
 * so the rules and the activity log get exercised along the way.
 *
 *   npm run db:reset   (schema + seed)
 */
import bcrypt from 'bcryptjs';
import { exec, one, pool, q } from './pool';
import { loadUser } from '../middleware/auth';
import * as wf from '../services/workflow';
import { runSchedulerTick } from '../services/scheduler';

const STAFF_PASSWORD = 'Cpstl@2026';
const COUNTER_PASSWORD = 'Count@2026';

// fixed-seed random numbers, so every reset gives the same data
let seed = 20261206;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1));

const CATALOG: { d: string; u: string; p: [number, number] }[] = [
  { d: 'HEX BOLT M{n} X {l} GALV', u: 'EA', p: [45, 380] },
  { d: 'HEX NUT M{n} SS304', u: 'EA', p: [18, 120] },
  { d: 'FLAT WASHER M{n} MS', u: 'EA', p: [4, 30] },
  { d: 'STUD BOLT M{n} X {l} B7', u: 'EA', p: [210, 950] },
  { d: 'SPIRAL WOUND GASKET {i}" CL150', u: 'EA', p: [1450, 8800] },
  { d: 'GATE VALVE {i}" CL150 RF', u: 'EA', p: [38000, 265000] },
  { d: 'BALL VALVE {i}" SS 1000WOG', u: 'EA', p: [6200, 74000] },
  { d: 'CHECK VALVE {i}" SWING', u: 'EA', p: [21000, 140000] },
  { d: 'PIPE ELBOW 90DEG {i}" SCH40', u: 'EA', p: [950, 12500] },
  { d: 'PIPE TEE EQUAL {i}" SCH40', u: 'EA', p: [1400, 16800] },
  { d: 'WELD NECK FLANGE {i}" CL150', u: 'EA', p: [3100, 29000] },
  { d: 'BALL BEARING 62{b} 2RS', u: 'EA', p: [850, 6800] },
  { d: 'MECHANICAL SEAL {n}MM PUMP', u: 'EA', p: [24000, 118000] },
  { d: 'V-BELT B{l}', u: 'EA', p: [1150, 4300] },
  { d: 'O-RING VITON {n}MM', u: 'EA', p: [120, 950] },
  { d: 'FUEL FILTER ELEMENT {l}MIC', u: 'EA', p: [4800, 22000] },
  { d: 'PRESSURE GAUGE 0-{l} BAR 4"', u: 'EA', p: [5200, 18500] },
  { d: 'CABLE XLPE 4C X {n}SQMM', u: 'M', p: [980, 7600] },
  { d: 'CABLE PVC 3C X {b}SQMM', u: 'M', p: [240, 1650] },
  { d: 'CABLE GLAND EX-D M{l}', u: 'EA', p: [2100, 9800] },
  { d: 'CIRCUIT BREAKER MCB {n}A 3P', u: 'EA', p: [3900, 21000] },
  { d: 'LED FLOOD LIGHT {l}W EXPROOF', u: 'EA', p: [42000, 168000] },
  { d: 'GREASE EP2 LITHIUM 18KG', u: 'PAIL', p: [14200, 19800] },
  { d: 'GEAR OIL ISO VG {l}', u: 'L', p: [1350, 2600] },
  { d: 'SAFETY HELMET CLASS E', u: 'EA', p: [1900, 3400] },
  { d: 'NITRILE GLOVES SIZE {s}', u: 'PR', p: [450, 1200] },
  { d: 'SAFETY SHOE SIZE {n}', u: 'PR', p: [8800, 16500] },
  { d: 'FIRE EXTINGUISHER DCP {b}KG', u: 'EA', p: [9600, 24000] },
  { d: 'TEFLON TAPE 12MM', u: 'ROL', p: [90, 260] },
  { d: 'WELDING ELECTRODE E7018 {b}MM', u: 'KG', p: [1450, 2900] },
];

function material(i: number) {
  const c = pick(CATALOG);
  const d = c.d
    .replace('{n}', String(pick([8, 10, 12, 16, 20, 24, 25, 32, 40, 50])))
    .replace('{l}', String(pick([30, 40, 50, 60, 80, 100, 120, 150, 200, 320])))
    .replace('{i}', pick(['1/2', '3/4', '1', '1-1/2', '2', '3', '4', '6', '8']))
    .replace('{b}', String(pick([2, 4, 5, 6, 9, 10, 12])))
    .replace('{s}', pick(['8', '9', '10', 'L', 'XL']));
  const code = i % 9 === 0 ? `${7000000 + i * 37}${pick(['A', 'B', 'C'])}` : String(10000000 + i * 113).padStart(10, '0');
  const price = Math.round((c.p[0] + rnd() * (c.p[1] - c.p[0])) * 100) / 100;
  return { code, desc: d, unit: c.u, price };
}

async function main() {
  const hash = await bcrypt.hash(STAFF_PASSWORD, 10);
  const counterHash = await bcrypt.hash(COUNTER_PASSWORD, 10);
  const role = async (code: string) => (await one<any>('SELECT role_id FROM roles WHERE role_code = ?', [code])).role_id;

  // ---------------------------------------------------------- locations & stores
  const locs: Record<string, number> = {};
  for (const [code, name, type, status] of [
    ['3021', 'Plant 3021 — Main Terminal', 'PLANT', 'ACTIVE'],
    ['3045', 'Plant 3045 — Revenue Stores', 'PLANT', 'ACTIVE'],
    ['3050', 'Plant 3050 — Northern Terminal', 'PLANT', 'ACTIVE'],
    ['D01', 'Depot 01 (onboarding)', 'DEPOT', 'ONBOARDING'],
  ]) {
    locs[code] = (await exec('INSERT INTO locations (location_code, location_name, location_type, status) VALUES (?, ?, ?, ?)', [code, name, type, status])).insertId;
  }
  const stores: Record<string, number> = {};
  for (const [plant, sloc, name] of [
    ['3021', 'HARD', 'Hardware Store'], ['3021', 'ELEC', 'Electrical Store'],
    ['3045', 'REVN', 'Revenue Store'], ['3045', 'SPAR', 'Spares Store'],
    ['3050', 'GENL', 'General Store'],
  ]) {
    stores[`${plant}/${sloc}`] = (await exec('INSERT INTO stores (location_id, sloc_code, store_name) VALUES (?, ?, ?)', [locs[plant], sloc, name])).insertId;
  }

  // ---------------------------------------------------------- materials & stock records
  let matIndex = 1;
  const layout: [string, number, 'lmn' | 'std'][] = [
    ['3021/HARD', 180, 'lmn'], ['3021/ELEC', 90, 'std'], ['3045/REVN', 140, 'std'], ['3045/SPAR', 70, 'std'], ['3050/GENL', 80, 'std'],
  ];
  const matIds: number[] = [];
  const meta = new Map<number, { unit: string; price: number }>();
  for (const [key, n, style] of layout) {
    const storeId = stores[key];
    let rack = style === 'lmn' ? 28 : 1;
    let shelf = 0;
    let bin = 0;
    const rows: unknown[][] = [];
    for (let k = 1; k <= n; k++) {
      // reuse some existing materials so the same Mat Code exists in several stores
      let matId: number;
      if (matIds.length > 40 && rnd() < 0.12) {
        matId = pick(matIds);
      } else {
        const m = material(matIndex++);
        matId = (await exec('INSERT INTO materials (mat_code, description, unit) VALUES (?, ?, ?)', [m.code, m.desc, m.unit])).insertId;
        matIds.push(matId);
        meta.set(matId, { unit: m.unit, price: m.price });
      }
      const { unit, price } = meta.get(matId)!;
      bin++;
      if (bin > between(4, 7)) { bin = 1; shelf++; }
      if (shelf > 3) { shelf = 0; rack++; }
      const L = 'ABCDEFGHJKLMNP';
      const rackBin = style === 'lmn'
        ? `${rack}-${L[(shelf + 9) % L.length]}-${L[(bin + 10) % L.length]}-${L[(bin + shelf + 11) % L.length]}`
        : `${String(rack).padStart(2, '0')}-${'ABCD'[shelf]}-${String(bin).padStart(2, '0')}`;
      const cap = price > 20000 ? 12 : price > 3000 ? 60 : 400;
      const book = unit === 'M' || unit === 'L' || unit === 'KG' ? Math.round(rnd() * cap * 2 * 10) / 10 : between(0, cap);
      rows.push([storeId, matId, k, rackBin, k, book, price]);
    }
    await pool.query('INSERT IGNORE INTO stock_records (store_id, material_id, ser_no, rack_bin, sort_order, book_balance, unit_price) VALUES ?', [rows]);
  }

  // ---------------------------------------------------------- users
  const staff: [string, string, string, string, string[]][] = [
    ['head', 'System Administrator', 'HEAD', 'Head of Finance & Systems', []],
    ['fm.dilani', 'Dilani Wickramasinghe', 'FINANCE_MANAGER', 'Finance Manager', []],
    ['acc.kasun', 'Kasun Mendis', 'ACCOUNTANT', 'Accountant', ['3021', '3045']],
    ['acc.tharushi', 'Tharushi Perera', 'ACCOUNTANT', 'Accountant', ['3045', '3050']],
    ['bm.nimali', 'Nimali Fernando', 'BRANCH_MANAGER', 'Branch Manager – Plant 3021', ['3021']],
    ['bm.ruwan', 'Ruwan Jayasuriya', 'BRANCH_MANAGER', 'Branch Manager – Plant 3045', ['3045']],
    ['bm.chaminda', 'Chaminda Silva', 'BRANCH_MANAGER', 'Branch Manager – Plant 3050', ['3050']],
    ['sm.lahiru', 'Lahiru Bandara', 'STOCK_MANAGER', 'Stock Manager – Plant 3021', ['3021']],
  ];
  const uid: Record<string, number> = {};
  for (const [username, name, roleCode, designation, scope] of staff) {
    uid[username] = (await exec(
      'INSERT INTO users (role_id, username, full_name, designation, password_hash, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [await role(roleCode), username, name, designation, hash, uid.head ?? null],
    )).insertId;
    for (const l of scope) await exec('INSERT INTO user_locations (user_id, location_id) VALUES (?, ?)', [uid[username], locs[l]]);
  }
  const counterNames = ['Saman Kumara', 'Ishara Madushani', 'Nuwan Pradeep', 'Hasini Dilrukshi', 'Pradeep Ranasinghe'];
  for (let i = 0; i < counterNames.length; i++) {
    const username = `counter_00${i + 1}`;
    uid[username] = (await exec(
      'INSERT INTO users (role_id, username, full_name, password_hash, is_temporary, created_by) VALUES (?, ?, ?, ?, 1, ?)',
      [await role('COUNTER'), username, counterNames[i], counterHash, uid['fm.dilani']],
    )).insertId;
    const hours = i === 4 ? 1.5 : 24 * 6;
    await exec(
      'INSERT INTO counter_credentials (user_id, valid_from, valid_until, issued_by) VALUES (?, DATE_SUB(NOW(), INTERVAL 2 DAY), DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)',
      [uid[username], Math.round(hours * 60), uid['fm.dilani']],
    );
  }
  // a Counter whose login has already expired; their history should still show
  uid.counter_old = (await exec(
    `INSERT INTO users (role_id, username, full_name, password_hash, is_temporary, status, created_by) VALUES (?, 'counter_x01', 'Former Counter', ?, 1, 'EXPIRED', ?)`,
    [await role('COUNTER'), counterHash, uid['fm.dilani']],
  )).insertId;
  await exec(`INSERT INTO counter_credentials (user_id, valid_from, valid_until, status, issued_by, closed_at) VALUES (?, DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 38 DAY), 'EXPIRED', ?, DATE_SUB(NOW(), INTERVAL 38 DAY))`, [uid.counter_old, uid['fm.dilani']]);

  const U = async (name: string) => loadUser(uid[name]);
  const fm = await U('fm.dilani');
  const acc = await U('acc.kasun');
  const acc2 = await U('acc.tharushi');
  const hours = (h: number) => new Date(Date.now() + h * 3600_000);
  const itemsOf = async (sessionId: number) => (await q<any>('SELECT session_item_id FROM session_items WHERE session_id = ? ORDER BY seq_no', [sessionId])).map((x) => x.session_item_id);
  const recordsOf = async (store: string, limit: number) =>
    (await q<any>('SELECT stock_record_id FROM stock_records WHERE store_id = ? ORDER BY sort_order LIMIT ?', [stores[store], limit])).map((x) => x.stock_record_id);

  /** Counter enters every item; `wrong` = indexes counted differently from book. */
  async function countAll(counterName: string, assignmentId: number, wrong: Set<number>, upto?: number) {
    const c = await U(counterName);
    const items = await q<any>(
      `SELECT ai.session_item_id, si.book_qty FROM assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id WHERE ai.assignment_id = ? ORDER BY ai.seq_no`,
      [assignmentId],
    );
    for (let i = 0; i < (upto ?? items.length); i++) {
      const it = items[i];
      const book = Number(it.book_qty);
      let qty = wrong.has(i) ? Math.max(0, Math.round(book + pick([-12, -5, -3, -2, -1, 1, 2, 4, 8]))) : book;
      if (wrong.has(i) && qty === book) qty = book + 3;
      await wf.saveDraftCount(c, assignmentId, it.session_item_id, qty, wrong.has(i) && rnd() < 0.4 ? 'Some items found in adjacent bin' : null);
    }
    if (upto === undefined) return wf.submitAssignment(c, assignmentId);
  }

  // ---------------------------------------------------------- Session A: Plant 3045 REVN, finished and closed
  const sA = await wf.createSession(fm, { name: 'Quarterly count – Revenue Store', locationId: locs['3045'], storeIds: [stores['3045/REVN']], notes: 'Q3 quarterly verification.' });
  await wf.addSessionItems(acc, sA.sessionId, await recordsOf('3045/REVN', 80));
  const aItems = await itemsOf(sA.sessionId);
  const a1 = await wf.createAssignment(acc, sA.sessionId, { counterId: uid.counter_004, sessionItemIds: aItems.slice(0, 40), startAt: hours(-30), deadlineAt: hours(48), type: 'FIRST', title: 'Racks 01–04' });
  const a2 = await wf.createAssignment(acc, sA.sessionId, { counterId: uid.counter_003, sessionItemIds: aItems.slice(40), startAt: hours(-30), deadlineAt: hours(48), type: 'FIRST', title: 'Racks 05–08' });
  await countAll('counter_004', a1.assignmentId, new Set([5, 17]));
  await countAll('counter_003', a2.assignmentId, new Set([9]));
  const countedA = (await q<any>(`SELECT session_item_id FROM session_items WHERE session_id = ? AND item_status = 'COUNTED'`, [sA.sessionId])).map((x) => x.session_item_id);
  await wf.verifyItems(acc, countedA);
  const discA = await q<any>(`SELECT d.discrepancy_id FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id WHERE si.session_id = ? ORDER BY d.discrepancy_id`, [sA.sessionId]);
  await wf.resolveDiscrepancy(acc, discA[0].discrepancy_id, { resolution: 'ACCEPT_BOOK', note: 'Items located in the receiving bay; book balance is correct.' });
  await wf.resolveDiscrepancy(acc, discA[1].discrepancy_id, { resolution: 'PROPOSE_ADJUSTMENT', note: 'Damaged units written off during monsoon flooding (incident report IR-114).' });
  await wf.resolveDiscrepancy(acc2, discA[2].discrepancy_id, { resolution: 'PROPOSE_ADJUSTMENT', note: 'Unrecorded issue to maintenance; issue note not posted.' });
  const appr = await q<any>(`SELECT approval_id FROM approvals ORDER BY approval_id`);
  const bmRuwan = await U('bm.ruwan');
  await wf.decideApproval(bmRuwan, appr[0].approval_id, 'APPROVED', 'Verified against incident report.');
  await wf.decideApproval(bmRuwan, appr[1].approval_id, 'APPROVED', 'Confirmed with maintenance supervisor.');
  await wf.closeSession(fm, sA.sessionId);

  // ---------------------------------------------------------- Session B: Plant 3021 HARD, still in progress
  const sB = await wf.createSession(fm, { name: 'Year-end count – Hardware Store', locationId: locs['3021'], storeIds: [stores['3021/HARD']], notes: 'Year-end 2026 full count. Rack & Bin order must be followed.' });
  await wf.addSessionItems(acc, sB.sessionId, await recordsOf('3021/HARD', 180));
  const bItems = await itemsOf(sB.sessionId);
  const b1 = await wf.createAssignment(acc, sB.sessionId, { counterId: uid.counter_001, sessionItemIds: bItems.slice(0, 55), startAt: hours(-6), deadlineAt: hours(10), type: 'FIRST', title: 'Racks 28–29' });
  const b2 = await wf.createAssignment(acc, sB.sessionId, { counterId: uid.counter_002, sessionItemIds: bItems.slice(55, 110), startAt: hours(-6), deadlineAt: hours(10), type: 'FIRST', title: 'Racks 30–31' });
  const b3 = await wf.createAssignment(acc2, sB.sessionId, { counterId: uid.counter_005, sessionItemIds: bItems.slice(110, 135), startAt: hours(-8), deadlineAt: hours(1), type: 'FIRST', title: 'Rack 32' });
  await wf.createAssignment(acc2, sB.sessionId, { counterId: uid.counter_003, sessionItemIds: bItems.slice(135, 165), startAt: hours(16), deadlineAt: hours(26), type: 'FIRST', title: 'Racks 33–34 (tomorrow)' });
  // items 165-180 stay unassigned on purpose

  await countAll('counter_001', b1.assignmentId, new Set([3, 11, 19, 27, 40, 48]));
  await countAll('counter_002', b2.assignmentId, new Set(), 31); // partially counted, not yet submitted
  await countAll('counter_005', b3.assignmentId, new Set(), 9);
  await exec('UPDATE count_assignments SET deadline_at = DATE_SUB(NOW(), INTERVAL 40 MINUTE), start_at = DATE_SUB(NOW(), INTERVAL 9 HOUR) WHERE assignment_id = ?', [b3.assignmentId]);

  const countedB = (await q<any>(`SELECT session_item_id FROM session_items WHERE session_id = ? AND item_status = 'COUNTED' ORDER BY seq_no`, [sB.sessionId])).map((x) => x.session_item_id);
  await wf.verifyItems(acc, countedB.slice(0, 30)); // the rest await verification
  const discB = await q<any>(`SELECT d.discrepancy_id, d.session_item_id FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id WHERE si.session_id = ? ORDER BY si.seq_no`, [sB.sessionId]);
  await wf.requestRecount(acc, [discB[0].session_item_id, discB[1].session_item_id], 'Large variance on high-value items');
  await wf.createAssignment(fm, sB.sessionId, { counterId: uid.counter_004, sessionItemIds: [discB[0].session_item_id, discB[1].session_item_id], startAt: hours(-1), deadlineAt: hours(5), type: 'RECOUNT', title: 'Recount – high value' });
  await wf.requestRecount(acc2, [discB[2].session_item_id], 'Counter remarked items in adjacent bin');
  await wf.resolveDiscrepancy(acc, discB[3].discrepancy_id, { resolution: 'PROPOSE_ADJUSTMENT', note: 'Recount not possible – items consumed in emergency repair (WO-5531).' });
  // discB[4], discB[5] remain OPEN

  // ---------------------------------------------------------- Session C: Plant 3050, draft
  const sC = await wf.createSession(acc2, { name: 'Spot check – General Store', locationId: locs['3050'], storeIds: [stores['3050/GENL']], notes: 'Random spot check requested by audit.' });
  await wf.addSessionItems(acc2, sC.sessionId, await recordsOf('3050/GENL', 40));

  await runSchedulerTick(); // flags the overdue assignment, sends notifications
  console.log('Seed complete.\n');
  console.log('  Staff password  :', STAFF_PASSWORD, '  (head, fm.dilani, acc.kasun, acc.tharushi, bm.nimali, bm.ruwan, bm.chaminda, sm.lahiru)');
  console.log('  Counter password:', COUNTER_PASSWORD, ' (counter_001 … counter_005)');
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
