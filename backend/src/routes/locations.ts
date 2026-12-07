import { Router } from 'express';
import { z } from 'zod';
import { exec, one, q } from '../db/pool';
import { assertLocation, requirePerm, scopeSql } from '../middleware/auth';
import { audit } from '../utils/audit';
import { notFound, parse } from '../utils/http';

const r = Router();

const locationSchema = z.object({
  locationCode: z.string().trim().min(1).max(20),
  locationName: z.string().trim().min(2).max(120),
  locationType: z.enum(['PLANT', 'BRANCH', 'DEPOT']),
  address: z.string().trim().max(255).optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ONBOARDING']).default('ACTIVE'),
});

r.get('/locations', requirePerm('location.view', 'session.view', 'material.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 'l.location_id');
  const rows = await q(
    `SELECT l.location_id AS id, l.location_code AS code, l.location_name AS name, l.location_type AS type,
            l.address, l.status, l.created_at AS createdAt,
            (SELECT COUNT(*) FROM stores s WHERE s.location_id = l.location_id) AS storeCount,
            (SELECT COUNT(*) FROM stock_records sr JOIN stores s ON s.store_id = sr.store_id WHERE s.location_id = l.location_id) AS recordCount,
            (SELECT COUNT(*) FROM stock_count_sessions ss WHERE ss.location_id = l.location_id AND ss.status IN ('DRAFT','ACTIVE','REVIEW')) AS openSessions,
            (SELECT MAX(closed_at) FROM stock_count_sessions ss WHERE ss.location_id = l.location_id AND ss.status = 'CLOSED') AS lastClosedAt
       FROM locations l WHERE ${sc.sql}
      ORDER BY FIELD(l.location_type,'PLANT','BRANCH','DEPOT'), l.location_code`,
    sc.params,
  );
  res.json(rows);
});

r.post('/locations', requirePerm('location.manage'), async (req, res) => {
  const b = parse(locationSchema, req.body);
  const x = await exec(
    'INSERT INTO locations (location_code, location_name, location_type, address, status) VALUES (?, ?, ?, ?, ?)',
    [b.locationCode, b.locationName, b.locationType, b.address ?? null, b.status],
  );
  await audit(req.user!, { action: 'LOCATION_CREATE', entityType: 'location', entityId: x.insertId, summary: `Added ${b.locationType.toLowerCase()} ${b.locationCode} – ${b.locationName}` }, undefined, req);
  res.status(201).json({ id: x.insertId });
});

r.put('/locations/:id', requirePerm('location.manage'), async (req, res) => {
  const b = parse(locationSchema, req.body);
  const before = await one('SELECT * FROM locations WHERE location_id = ?', [req.params.id]);
  if (!before) throw notFound('Location');
  await exec(
    'UPDATE locations SET location_code = ?, location_name = ?, location_type = ?, address = ?, status = ? WHERE location_id = ?',
    [b.locationCode, b.locationName, b.locationType, b.address ?? null, b.status, req.params.id],
  );
  await audit(req.user!, { action: 'LOCATION_UPDATE', entityType: 'location', entityId: String(req.params.id), summary: `Updated location ${b.locationCode}`, details: { before, after: b } }, undefined, req);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ stores
r.get('/stores', requirePerm('location.view', 'session.view', 'material.view'), async (req, res) => {
  const sc = scopeSql(req.user!, 's.location_id');
  const params: unknown[] = [...sc.params];
  let where = sc.sql;
  if (req.query.locationId) { where += ' AND s.location_id = ?'; params.push(req.query.locationId); }
  const rows = await q(
    `SELECT s.store_id AS id, s.location_id AS locationId, l.location_code AS plant, l.location_name AS locationName,
            s.sloc_code AS sloc, s.store_name AS name, s.status,
            (SELECT COUNT(*) FROM stock_records sr WHERE sr.store_id = s.store_id) AS recordCount,
            (SELECT COALESCE(SUM(sr.book_balance * sr.unit_price),0) FROM stock_records sr WHERE sr.store_id = s.store_id) AS bookValue
       FROM stores s JOIN locations l ON l.location_id = s.location_id
      WHERE ${where} ORDER BY l.location_code, s.sloc_code`,
    params,
  );
  res.json(rows);
});

const storeSchema = z.object({
  locationId: z.number().int().positive(),
  sloc: z.string().trim().min(1).max(20).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

r.post('/stores', requirePerm('location.manage'), async (req, res) => {
  const b = parse(storeSchema, req.body);
  assertLocation(req.user!, b.locationId);
  const x = await exec('INSERT INTO stores (location_id, sloc_code, store_name, status) VALUES (?, ?, ?, ?)', [b.locationId, b.sloc, b.name, b.status]);
  await audit(req.user!, { action: 'STORE_CREATE', entityType: 'store', entityId: x.insertId, summary: `Added store ${b.sloc} – ${b.name}` }, undefined, req);
  res.status(201).json({ id: x.insertId });
});

r.put('/stores/:id', requirePerm('location.manage'), async (req, res) => {
  const b = parse(storeSchema, req.body);
  const before = await one<any>('SELECT * FROM stores WHERE store_id = ?', [req.params.id]);
  if (!before) throw notFound('Store');
  await exec('UPDATE stores SET location_id = ?, sloc_code = ?, store_name = ?, status = ? WHERE store_id = ?', [b.locationId, b.sloc, b.name, b.status, req.params.id]);
  await audit(req.user!, { action: 'STORE_UPDATE', entityType: 'store', entityId: String(req.params.id), summary: `Updated store ${b.sloc}`, details: { before, after: b } }, undefined, req);
  res.json({ ok: true });
});

export default r;
