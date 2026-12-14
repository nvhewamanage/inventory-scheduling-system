import { Request, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { exec, inList, one, q, tx } from '../db/pool';
import { AuthUser, assertLocation, requirePerm, scopeSql } from '../middleware/auth';
import { audit } from '../utils/audit';
import { getConfig } from '../utils/config';
import { badRequest, conflict, notFound, paging, parse, str } from '../utils/http';
import { MATERIAL_PDF_COLUMNS, materialPdfRows, materialSheetXlsx, parseMaterialWorkbook, SheetRow, tablePdf } from '../utils/sheets';
import { cleanRackBin, isNoCode } from '../utils/walkOrder';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

/**
 * What happened to a record at its latest count (cancelled counts ignored):
 * NOT_COUNTED · IN_PROGRESS (counted, still being checked / recounted / approved) ·
 * CHECKED (verified, book balance unchanged) · UPDATED (book balance changed by an approved adjustment).
 */
const UPDATE_STATE = `CASE
  WHEN last_si.session_item_id IS NULL THEN 'NOT_COUNTED'
  WHEN last_si.item_status = 'ADJUSTED' THEN 'UPDATED'
  WHEN last_si.item_status = 'VERIFIED' THEN 'CHECKED'
  ELSE 'IN_PROGRESS' END`;
export const UPDATE_STATES = ['NOT_COUNTED', 'IN_PROGRESS', 'CHECKED', 'UPDATED'] as const;

/** Shared WHERE builder for the inventory list (also used by exports and "select all matching"). */
function inventoryFilter(user: AuthUser, query: Record<string, unknown>, opts: { ignoreState?: boolean } = {}) {
  const sc = scopeSql(user, 's.location_id');
  let where = sc.sql;
  const params: unknown[] = [...sc.params];
  if (query.locationId) { where += ' AND s.location_id = ?'; params.push(Number(query.locationId)); }
  if (query.storeId) { where += ' AND sr.store_id = ?'; params.push(Number(query.storeId)); }
  if (str(query.status)) { where += ' AND sr.status = ?'; params.push(query.status); }
  if (str(query.rack)) { where += ' AND sr.rack_bin LIKE ?'; params.push(`${query.rack}%`); }
  if (str(query.q)) {
    where += ' AND (m.mat_code LIKE ? OR m.description LIKE ? OR sr.rack_bin LIKE ?)';
    params.push(`%${query.q}%`, `%${query.q}%`, `${query.q}%`);
  }
  if (!opts.ignoreState && UPDATE_STATES.includes(query.updateState as any)) { where += ` AND ${UPDATE_STATE} = ?`; params.push(query.updateState); }
  if (query.inSession === 'none') where += ' AND lock_si.session_item_id IS NULL';
  if (query.inSession === 'any') where += ' AND lock_si.session_item_id IS NOT NULL';
  if (query.ids) {
    const ids = String(query.ids).split(',').map(Number).filter(Boolean);
    if (ids.length) { where += ` AND sr.stock_record_id IN (${inList(ids)})`; params.push(...ids); }
  }
  return { where, params };
}

const INVENTORY_FROM = `
  FROM stock_records sr
  JOIN materials m ON m.material_id = sr.material_id
  JOIN stores s ON s.store_id = sr.store_id
  JOIN locations l ON l.location_id = s.location_id
  LEFT JOIN session_items lock_si ON lock_si.active_lock = sr.stock_record_id
  LEFT JOIN stock_count_sessions lock_s ON lock_s.session_id = lock_si.session_id
  LEFT JOIN session_items last_si ON last_si.session_item_id = (
    SELECT MAX(x.session_item_id) FROM session_items x JOIN stock_count_sessions xs ON xs.session_id = x.session_id
     WHERE x.stock_record_id = sr.stock_record_id AND x.attempts > 0 AND xs.status <> 'CANCELLED')
  LEFT JOIN stock_count_sessions last_s ON last_s.session_id = last_si.session_id
  LEFT JOIN count_entries c1 ON c1.session_item_id = last_si.session_item_id AND c1.attempt_no = 1
  LEFT JOIN count_entries c2 ON c2.session_item_id = last_si.session_item_id AND c2.attempt_no = last_si.attempts AND last_si.attempts >= 2`;

const INVENTORY_COLS = `
  sr.stock_record_id AS id, sr.ser_no AS serNo, m.mat_code AS matCode, m.description, m.unit,
  l.location_code AS plant, s.sloc_code AS sloc, sr.rack_bin AS rackBin, sr.book_balance AS bookBalance,
  sr.unit_price AS unitPrice, sr.status, sr.sort_order AS sortOrder, sr.store_id AS storeId, s.location_id AS locationId,
  sr.updated_at AS updatedAt, lock_s.session_id AS activeSessionId, lock_s.session_code AS activeSessionCode,
  c1.counted_qty AS count1, c2.counted_qty AS count2,
  last_si.book_qty - COALESCE(c2.counted_qty, c1.counted_qty) AS short,
  ${UPDATE_STATE} AS updateState, last_si.item_status AS lastItemStatus, last_si.session_item_id AS lastSessionItemId,
  last_si.book_qty AS countedBook, last_si.final_qty AS finalQty, last_si.verified_at AS checkedAt,
  COALESCE(c2.submitted_at, c1.submitted_at) AS countedAt, last_s.session_code AS lastSessionCode`;

const ORDER = 'ORDER BY l.location_code, s.sloc_code, sr.sort_order, sr.stock_record_id';

r.get('/stock-records', requirePerm('material.view'), async (req, res) => {
  const { where, params } = inventoryFilter(req.user!, req.query);
  if (req.query.idsOnly === '1') {
    const rows = await q<any>(`SELECT sr.stock_record_id AS id ${INVENTORY_FROM} WHERE ${where} ${ORDER} LIMIT 20000`, params);
    return res.json(rows.map((x) => x.id));
  }
  const { page, pageSize, offset } = paging(req.query, 100, 2000);
  const all = inventoryFilter(req.user!, req.query, { ignoreState: true });
  const [rows, total, byState] = await Promise.all([
    q(`SELECT ${INVENTORY_COLS} ${INVENTORY_FROM} WHERE ${where} ${ORDER} LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    one<any>(`SELECT COUNT(*) n, COALESCE(SUM(sr.book_balance * sr.unit_price),0) v ${INVENTORY_FROM} WHERE ${where}`, params),
    // how many records are in each update state, for the same filters (ignoring the state filter itself)
    q<any>(`SELECT ${UPDATE_STATE} AS state, COUNT(*) AS n ${INVENTORY_FROM} WHERE ${all.where} GROUP BY state`, all.params),
  ]);
  const states = Object.fromEntries(UPDATE_STATES.map((k) => [k, Number(byState.find((b) => b.state === k)?.n ?? 0)]));
  res.json({ rows, total: total.n, bookValue: total.v, states, page, pageSize });
});

r.get('/stock-records/racks', requirePerm('material.view', 'session.view'), async (req, res) => {
  // rack prefixes (e.g. "01", "30-L") for quick filters, in source order
  const storeId = Number(req.query.storeId);
  if (!storeId) throw badRequest('storeId required');
  const rows = await q<any>(
    `SELECT SUBSTRING_INDEX(rack_bin, '-', 1) AS rack, COUNT(*) AS items, MIN(sort_order) AS firstOrder
       FROM stock_records WHERE store_id = ? GROUP BY rack ORDER BY firstOrder`,
    [storeId],
  );
  res.json(rows);
});

const recordSchema = z.object({
  storeId: z.number().int().positive(),
  matCode: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(255),
  unit: z.string().trim().min(1).max(12),
  rackBin: z.string().trim().max(40).default('').transform(cleanRackBin), // '-' and 'N/A' mean none
  serNo: z.number().int().nullable().optional(),
  bookBalance: z.number().min(0),
  unitPrice: z.number().min(0),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

async function storeLoc(storeId: number) {
  const s = await one<any>('SELECT location_id FROM stores WHERE store_id = ?', [storeId]);
  if (!s) throw notFound('Store');
  return s.location_id as number;
}

r.post('/stock-records', requirePerm('material.manage'), async (req, res) => {
  const b = parse(recordSchema, req.body);
  assertLocation(req.user!, await storeLoc(b.storeId));
  const id = await tx(async (conn) => {
    let m = await one<any>('SELECT material_id FROM materials WHERE mat_code = ?', [b.matCode], conn);
    if (!m) {
      const x = await exec('INSERT INTO materials (mat_code, description, unit) VALUES (?, ?, ?)', [b.matCode, b.description, b.unit], conn);
      m = { material_id: x.insertId };
    }
    const max = await one<any>('SELECT COALESCE(MAX(sort_order),0) mx FROM stock_records WHERE store_id = ?', [b.storeId], conn);
    const x = await exec(
      `INSERT INTO stock_records (store_id, material_id, ser_no, rack_bin, sort_order, book_balance, unit_price, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.storeId, m.material_id, b.serNo ?? null, b.rackBin, max.mx + 1, b.bookBalance, b.unitPrice, b.status],
      conn,
    );
    await audit(req.user!, { action: 'STOCK_RECORD_CREATE', entityType: 'stock_record', entityId: x.insertId, summary: `Added ${b.matCode} at ${b.rackBin || '(no bin)'}`, details: b }, conn, req);
    return x.insertId;
  });
  res.status(201).json({ id });
});

r.put('/stock-records/:id', requirePerm('material.manage'), async (req, res) => {
  const b = parse(recordSchema.omit({ storeId: true, matCode: true }), req.body);
  const id = Number(req.params.id);
  const before = await one<any>(
    `SELECT sr.*, s.location_id, m.mat_code, m.material_id, lock_si.session_item_id AS locked
       FROM stock_records sr JOIN stores s ON s.store_id = sr.store_id JOIN materials m ON m.material_id = sr.material_id
       LEFT JOIN session_items lock_si ON lock_si.active_lock = sr.stock_record_id WHERE sr.stock_record_id = ?`,
    [id],
  );
  if (!before) throw notFound('Stock record');
  assertLocation(req.user!, before.location_id);
  if (before.locked && (Number(before.book_balance) !== b.bookBalance || before.rack_bin !== b.rackBin)) {
    throw conflict('This material is in an open stock count. Book balance and Rack & Bin cannot change until the count is closed.');
  }
  await tx(async (conn) => {
    await exec('UPDATE materials SET description = ?, unit = ? WHERE material_id = ?', [b.description, b.unit, before.material_id], conn);
    await exec(
      'UPDATE stock_records SET ser_no = ?, rack_bin = ?, book_balance = ?, unit_price = ?, status = ? WHERE stock_record_id = ?',
      [b.serNo ?? null, b.rackBin, b.bookBalance, b.unitPrice, b.status, id],
      conn,
    );
    await audit(req.user!, {
      action: 'STOCK_RECORD_UPDATE', entityType: 'stock_record', entityId: id, summary: `Edited ${before.mat_code} (${b.rackBin})`,
      details: { before: { rackBin: before.rack_bin, bookBalance: before.book_balance, unitPrice: before.unit_price, status: before.status }, after: b },
    }, conn, req);
  });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ Excel import
r.post('/stock-records/import', requirePerm('material.import'), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Attach an .xls or .xlsx file');
  const commit = req.body.mode === 'commit';
  const updateBalances = req.body.updateBalances !== 'false';
  // Uploading into one store (e.g. a Branch Manager's store page): every row goes to that store
  const targetStoreId = Number(req.body.storeId) || null;
  let target: any = null;
  if (targetStoreId) {
    target = await one<any>(
      `SELECT s.store_id, s.sloc_code, s.store_name, l.location_code, l.location_id FROM stores s JOIN locations l ON l.location_id = s.location_id WHERE s.store_id = ?`,
      [targetStoreId],
    );
    if (!target) throw notFound('Store');
    assertLocation(req.user!, target.location_id);
  }
  let parsed;
  try {
    parsed = parseMaterialWorkbook(req.file.buffer, { storeKnown: !!target });
  } catch (e: any) {
    throw badRequest(e.message ?? 'Could not read the workbook');
  }
  const { rows, errors, sheet } = parsed;
  if (!rows.length) throw badRequest('No material rows found', errors);

  const stores = await q<any>(
    `SELECT s.store_id, s.sloc_code, l.location_code, l.location_id FROM stores s JOIN locations l ON l.location_id = s.location_id`,
  );
  const storeKey = (plant: string, sloc: string) => `${plant.toUpperCase()}|${sloc.toUpperCase()}`;
  const storeMap = new Map(stores.map((s) => [storeKey(s.location_code, s.sloc_code), s]));
  const unknown = new Map<string, number>();
  const valid = rows.filter((row) => {
    if (target) {
      // blank Plant/SLoc cells take the store's; a different store's rows are refused, not moved
      const plant = row.plant || target.location_code, sloc = row.sloc || target.sloc_code;
      if (storeKey(plant, sloc) !== storeKey(target.location_code, target.sloc_code)) {
        errors.push({ rowNo: row.rowNo, message: `Belongs to ${plant} / ${sloc}, not ${target.location_code} / ${target.sloc_code}` });
        return false;
      }
      row.plant = target.location_code; row.sloc = target.sloc_code;
      return true;
    }
    const s = storeMap.get(storeKey(row.plant, row.sloc));
    if (!s) { unknown.set(`${row.plant} / ${row.sloc}`, (unknown.get(`${row.plant} / ${row.sloc}`) ?? 0) + 1); return false; }
    if (req.user!.locationIds && !req.user!.locationIds.includes(s.location_id)) {
      errors.push({ rowNo: row.rowNo, message: `Plant ${row.plant} is outside your scope` });
      return false;
    }
    return true;
  });

  const summary = await tx(async (conn) => {
    const codes = [...new Set(valid.map((v) => v.matCode))];
    const existingMats = new Map<string, number>();
    for (let i = 0; i < codes.length; i += 1000) {
      const chunk = codes.slice(i, i + 1000);
      const ms = await q<any>(`SELECT material_id, mat_code FROM materials WHERE mat_code IN (${inList(chunk)})`, chunk, conn);
      ms.forEach((m) => existingMats.set(m.mat_code, m.material_id));
    }
    const newMaterials = codes.filter((c) => !existingMats.has(c)).length;

    let created = 0, updated = 0, unchanged = 0, locked = 0;
    const position = new Map<number, number>(); // per-store running position = source order
    for (const row of valid) {
      const store = storeMap.get(storeKey(row.plant, row.sloc))!;
      const pos = (position.get(store.store_id) ?? 0) + 1;
      position.set(store.store_id, pos);
      let matId = existingMats.get(row.matCode);
      if (!matId) {
        if (!commit) { created++; continue; }
        const x = await exec('INSERT INTO materials (mat_code, description, unit) VALUES (?, ?, ?)', [row.matCode, row.description, row.unit], conn);
        matId = x.insertId;
        existingMats.set(row.matCode, matId);
      }
      const ex = await one<any>(
        `SELECT sr.stock_record_id, sr.book_balance, sr.unit_price, sr.sort_order, sr.ser_no, lock_si.session_item_id AS locked
           FROM stock_records sr LEFT JOIN session_items lock_si ON lock_si.active_lock = sr.stock_record_id
          WHERE sr.store_id = ? AND sr.material_id = ? AND sr.rack_bin = ?`,
        [store.store_id, matId, row.rackBin],
        conn,
      );
      if (!ex) {
        created++;
        if (commit) {
          await exec(
            `INSERT INTO stock_records (store_id, material_id, ser_no, rack_bin, sort_order, book_balance, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [store.store_id, matId, row.serNo, row.rackBin, pos, row.bookBalance, row.unitPrice],
            conn,
          );
        }
        continue;
      }
      const balanceChanged = updateBalances && (Number(ex.book_balance) !== row.bookBalance || Number(ex.unit_price) !== row.unitPrice);
      if (balanceChanged && ex.locked) { locked++; continue; }
      if (!balanceChanged && ex.sort_order === pos && ex.ser_no === row.serNo) { unchanged++; continue; }
      updated++;
      if (commit) {
        await exec(
          `UPDATE stock_records SET sort_order = ?, ser_no = ?, book_balance = IF(?, ?, book_balance), unit_price = IF(?, ?, unit_price) WHERE stock_record_id = ?`,
          [pos, row.serNo, balanceChanged, row.bookBalance, balanceChanged, row.unitPrice, ex.stock_record_id],
          conn,
        );
      }
    }
    const result = {
      sheet, totalRows: rows.length, validRows: valid.length, newMaterials, created, updated, unchanged,
      // shown as information only: these rows are accepted
      noMaterialNumber: valid.filter((v) => isNoCode(v.matCode)).length, noRackBin: valid.filter((v) => !v.rackBin).length,
      lockedSkipped: locked, errors: errors.slice(0, 200), errorCount: errors.length,
      unknownStores: [...unknown.entries()].map(([k, n]) => ({ store: k, rows: n })),
      sample: valid.slice(0, 15),
      committed: commit,
    };
    if (commit) {
      await audit(req.user!, {
        action: 'MATERIAL_IMPORT', entityType: 'import', entityId: req.file!.originalname,
        summary: `Imported ${req.file!.originalname}${target ? ` into ${target.location_code} / ${target.sloc_code}` : ''}: ${created} new, ${updated} updated, ${locked} skipped (locked)`,
        details: { ...result, sample: undefined, errors: undefined },
      }, conn, req);
    } else {
      throw Object.assign(new Error('preview'), { preview: result }); // roll back preview work
    }
    return result;
  }).catch((e) => {
    if (e.preview) return e.preview;
    throw e;
  });
  res.json(summary);
});

// ------------------------------------------------------------------ exports in CPSTL layout
async function inventorySheetRows(req: Request): Promise<SheetRow[]> {
  const { where, params } = inventoryFilter(req.user!, req.query);
  const rows = await q<any>(`SELECT ${INVENTORY_COLS} ${INVENTORY_FROM} WHERE ${where} ${ORDER} LIMIT 50000`, params);
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((x) => ({
    serNo: x.serNo, matCode: x.matCode, description: x.description, unit: x.unit, plant: x.plant, sloc: x.sloc,
    rackBin: x.rackBin, bookBalance: Number(x.bookBalance), unitPrice: Number(x.unitPrice),
    count1: num(x.count1), count2: num(x.count2), short: num(x.short),
  }));
}

export async function sendMaterialFile(res: any, format: string, fileBase: string, title: string, rows: SheetRow[], subtitle?: string) {
  const safe = fileBase.replace(/[^\w.-]+/g, '_');
  if (format === 'pdf') {
    const cfg = await getConfig();
    const buf = await tablePdf({ org: cfg.organization_name, title, subtitle, columns: MATERIAL_PDF_COLUMNS, rows: materialPdfRows(rows) });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}.pdf"`);
    return res.send(buf);
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${safe}.xlsx"`);
  res.send(materialSheetXlsx(rows));
}

r.get('/stock-records/export', requirePerm('material.view'), async (req, res) => {
  const rows = await inventorySheetRows(req);
  await audit(req.user!, { action: 'INVENTORY_EXPORT', entityType: 'export', summary: `Exported ${rows.length} inventory rows (${req.query.format ?? 'xlsx'})`, details: req.query }, undefined, req);
  await sendMaterialFile(res, String(req.query.format ?? 'xlsx'), `inventory_${new Date().toISOString().slice(0, 10)}`, 'Inventory Material List', rows, `${rows.length} items`);
});

// ------------------------------------------------------------------ selected-item documents (read-only, independent of sessions)
r.get('/documents', requirePerm('document.generate'), async (req, res) => {
  const mine = !req.user!.permissions.has('audit.view');
  const rows = await q(
    `SELECT d.request_id AS id, d.title, d.output_format AS format, d.file_name AS fileName, d.item_count AS itemCount,
            d.requested_at AS requestedAt, u.full_name AS requestedBy
       FROM document_requests d JOIN users u ON u.user_id = d.requested_by
      ${mine ? 'WHERE d.requested_by = ?' : ''} ORDER BY d.request_id DESC LIMIT 100`,
    mine ? [req.user!.id] : [],
  );
  res.json(rows);
});

r.post('/documents', requirePerm('document.generate'), async (req, res) => {
  const b = parse(
    z.object({
      title: z.string().trim().min(2).max(150),
      format: z.enum(['XLSX', 'PDF']),
      stockRecordIds: z.array(z.number().int()).min(1).max(20000),
      filters: z.record(z.string(), z.unknown()).optional(),
    }),
    req.body,
  );
  const sc = scopeSql(req.user!, 's.location_id');
  const ok = await q<any>(
    `SELECT sr.stock_record_id FROM stock_records sr JOIN stores s ON s.store_id = sr.store_id
      WHERE ${sc.sql} AND sr.stock_record_id IN (${inList(b.stockRecordIds)})`,
    [...sc.params, ...b.stockRecordIds],
  );
  if (ok.length !== new Set(b.stockRecordIds).size) throw badRequest('Some selected items do not exist or are outside your scope');
  const fileName = `${b.title.replace(/[^\w-]+/g, '_').slice(0, 60)}_${new Date().toISOString().slice(0, 10)}.${b.format.toLowerCase()}`;
  const id = await tx(async (conn) => {
    const x = await exec(
      'INSERT INTO document_requests (requested_by, title, output_format, file_name, item_count, filters) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user!.id, b.title, b.format, fileName, ok.length, JSON.stringify(b.filters ?? {})],
      conn,
    );
    await conn.query('INSERT INTO document_request_items (request_id, stock_record_id) VALUES ?', [ok.map((o) => [x.insertId, o.stock_record_id])]);
    await audit(req.user!, { action: 'DOCUMENT_GENERATE', entityType: 'document', entityId: x.insertId, summary: `Generated "${b.title}" (${ok.length} items, ${b.format})` }, conn, req);
    return x.insertId;
  });
  res.status(201).json({ id, fileName });
});

r.get('/documents/:id/download', requirePerm('document.generate'), async (req, res) => {
  const d = await one<any>('SELECT * FROM document_requests WHERE request_id = ?', [req.params.id]);
  if (!d) throw notFound('Document');
  if (d.requested_by !== req.user!.id && !req.user!.permissions.has('audit.view')) throw notFound('Document');
  const rows = await q<any>(
    `SELECT ${INVENTORY_COLS} ${INVENTORY_FROM}
       JOIN document_request_items di ON di.stock_record_id = sr.stock_record_id AND di.request_id = ? ${ORDER}`,
    [d.request_id],
  );
  const sheetRows: SheetRow[] = rows.map((x) => ({
    serNo: x.serNo, matCode: x.matCode, description: x.description, unit: x.unit, plant: x.plant, sloc: x.sloc,
    rackBin: x.rackBin, bookBalance: Number(x.bookBalance), unitPrice: Number(x.unitPrice),
  }));
  // Any document can be downloaded in either format; without ?format= it comes in the one it was made in.
  const format = req.query.format === 'xlsx' || req.query.format === 'pdf' ? req.query.format : d.output_format.toLowerCase();
  await sendMaterialFile(res, format, d.file_name.replace(/\.\w+$/, ''), d.title, sheetRows,
    `${sheetRows.length} selected items · requested ${new Date(d.requested_at).toLocaleString()}`);
});

export default r;
