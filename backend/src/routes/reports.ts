import { Router } from 'express';
import { q } from '../db/pool';
import { AuthUser, requirePerm, scopeSql } from '../middleware/auth';
import { audit } from '../utils/audit';
import { getConfig } from '../utils/config';
import { forbidden, notFound, str } from '../utils/http';
import { tablePdf, tableXlsx } from '../utils/sheets';

const r = Router();

type Col = { key: string; label: string; type?: 'number' | 'money' | 'date' | 'status' | 'text'; width?: number };
interface ReportDef {
  title: string;
  description: string;
  group: string;
  permission?: string;
  filters: ('location' | 'session' | 'dateRange' | 'status')[];
  statuses?: string[];
  columns: Col[];
  build: (u: AuthUser, f: Filters) => { sql: string; params: unknown[] };
}
interface Filters { locationId?: number; sessionId?: number; from?: string; to?: string; status?: string }

function where(u: AuthUser, f: Filters, locCol: string, dateCol?: string, sessionCol = 's.session_id') {
  const sc = scopeSql(u, locCol);
  let w = sc.sql;
  const p: unknown[] = [...sc.params];
  if (f.locationId) { w += ` AND ${locCol} = ?`; p.push(f.locationId); }
  if (f.sessionId) { w += ` AND ${sessionCol} = ?`; p.push(f.sessionId); }
  if (dateCol && f.from) { w += ` AND ${dateCol} >= ?`; p.push(f.from); }
  if (dateCol && f.to) { w += ` AND ${dateCol} < DATE_ADD(?, INTERVAL 1 DAY)`; p.push(f.to); }
  return { w, p };
}

const REPORTS: Record<string, ReportDef> = {
  'session-progress': {
    title: 'Stock count progress', group: 'Stock counts', description: 'How far each stock count has got: materials counted, settled and still showing a difference.',
    filters: ['location', 'dateRange', 'status'], statuses: ['DRAFT', 'ACTIVE', 'REVIEW', 'CLOSED', 'CANCELLED'],
    columns: [
      { key: 'code', label: 'Stock count' }, { key: 'name', label: 'Name' }, { key: 'location', label: 'Location' },
      { key: 'status', label: 'Status', type: 'status' }, { key: 'total', label: 'Items', type: 'number' },
      { key: 'counted', label: 'Counted', type: 'number' }, { key: 'finalised', label: 'Verified/Adjusted', type: 'number' },
      { key: 'openDisc', label: 'Open differences', type: 'number' }, { key: 'pct', label: 'Complete %', type: 'number' },
      { key: 'createdAt', label: 'Created', type: 'date' }, { key: 'closedAt', label: 'Closed', type: 'date' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 's.location_id', 's.created_at');
      return {
        sql: `SELECT s.session_code code, s.session_name name, CONCAT(l.location_code,' ',l.location_name) location, s.status,
                COUNT(si.session_item_id) total, SUM(si.attempts > 0) counted, SUM(si.item_status IN ('VERIFIED','ADJUSTED')) finalised,
                SUM(si.item_status IN ('DISCREPANCY','PENDING_APPROVAL','RECOUNT')) openDisc,
                ROUND(100 * SUM(si.item_status IN ('VERIFIED','ADJUSTED')) / NULLIF(COUNT(si.session_item_id),0), 1) pct,
                s.created_at createdAt, s.closed_at closedAt
              FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id LEFT JOIN session_items si ON si.session_id = s.session_id
             WHERE ${w} ${f.status ? 'AND s.status = ?' : ''} GROUP BY s.session_id ORDER BY s.session_id DESC`,
        params: f.status ? [...p, f.status] : p,
      };
    },
  },
  assignments: {
    title: 'Counter assignments', group: 'Stock counts', description: 'Which Counter was given which part of a count, with start time, deadline and progress.',
    filters: ['location', 'session', 'dateRange', 'status'], statuses: ['SCHEDULED', 'ACTIVE', 'OVERDUE', 'SUBMITTED', 'CANCELLED'],
    columns: [
      { key: 'code', label: 'Assignment' }, { key: 'type', label: 'Type' }, { key: 'session', label: 'Stock count' },
      { key: 'counter', label: 'Counter' }, { key: 'items', label: 'Items', type: 'number' }, { key: 'drafted', label: 'Counted', type: 'number' },
      { key: 'startAt', label: 'Start', type: 'date' }, { key: 'deadlineAt', label: 'Deadline', type: 'date' },
      { key: 'submittedAt', label: 'Submitted', type: 'date' }, { key: 'status', label: 'Status', type: 'status' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 's.location_id', 'a.start_at');
      return {
        sql: `SELECT a.assignment_code code, a.assignment_type type, s.session_code session, CONCAT(cu.username,' (',cu.full_name,')') counter,
                (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) items,
                (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) drafted,
                a.start_at startAt, a.deadline_at deadlineAt, a.submitted_at submittedAt, a.status
              FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN users cu ON cu.user_id = a.counter_id
             WHERE ${w} ${f.status ? 'AND a.status = ?' : ''} ORDER BY a.deadline_at DESC`,
        params: f.status ? [...p, f.status] : p,
      };
    },
  },
  overdue: {
    title: 'Late counting', group: 'Stock counts', description: 'Counter assignments that passed their deadline without being finished.',
    filters: ['location', 'session'],
    columns: [
      { key: 'code', label: 'Assignment' }, { key: 'session', label: 'Stock count' }, { key: 'counter', label: 'Counter' },
      { key: 'items', label: 'Items', type: 'number' }, { key: 'drafted', label: 'Counted so far', type: 'number' },
      { key: 'deadlineAt', label: 'Deadline', type: 'date' }, { key: 'hoursLate', label: 'Hours past deadline', type: 'number' }, { key: 'status', label: 'Status', type: 'status' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 's.location_id');
      return {
        sql: `SELECT a.assignment_code code, s.session_code session, cu.username counter,
                (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) items,
                (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) drafted,
                a.deadline_at deadlineAt, GREATEST(0, ROUND(TIMESTAMPDIFF(MINUTE, a.deadline_at, NOW())/60, 1)) hoursLate, a.status
              FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN users cu ON cu.user_id = a.counter_id
             WHERE ${w} AND a.status IN ('OVERDUE','ACTIVE') ORDER BY a.status = 'OVERDUE' DESC, a.deadline_at`,
        params: p,
      };
    },
  },
  discrepancies: {
    title: 'Differences found', group: 'Differences', description: 'Materials whose count did not match the book balance, with the value and how each was settled.',
    filters: ['location', 'session', 'dateRange', 'status'], statuses: ['OPEN', 'RECOUNT', 'PENDING_APPROVAL', 'RESOLVED'],
    columns: [
      { key: 'session', label: 'Stock count' }, { key: 'matCode', label: 'Mat Code' }, { key: 'description', label: 'Description' },
      { key: 'rackBin', label: 'Rack & Bin' }, { key: 'bookQty', label: 'Book', type: 'number' }, { key: 'countedQty', label: 'Counted', type: 'number' },
      { key: 'difference', label: 'Difference', type: 'number' }, { key: 'valueDifference', label: 'Value (LKR)', type: 'money' },
      { key: 'attempts', label: 'Attempts', type: 'number' }, { key: 'status', label: 'Status', type: 'status' },
      { key: 'resolution', label: 'Resolution' }, { key: 'resolvedBy', label: 'Resolved by' }, { key: 'resolvedAt', label: 'Resolved', type: 'date' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 's.location_id', 'd.created_at');
      return {
        sql: `SELECT s.session_code session, m.mat_code matCode, m.description, sr.rack_bin rackBin, d.book_qty bookQty, d.counted_qty countedQty,
                d.difference, d.value_difference valueDifference, si.attempts, d.status, d.resolution, ru.full_name resolvedBy, d.resolved_at resolvedAt
              FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id
              JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
              LEFT JOIN users ru ON ru.user_id = d.resolved_by
             WHERE ${w} ${f.status ? 'AND d.status = ?' : ''} ORDER BY ABS(d.value_difference) DESC`,
        params: f.status ? [...p, f.status] : p,
      };
    },
  },
  recounts: {
    title: 'Count history', group: 'Differences', description: 'Every count of every material, including recounts, and who counted it.',
    filters: ['location', 'session', 'dateRange'],
    columns: [
      { key: 'session', label: 'Stock count' }, { key: 'matCode', label: 'Mat Code' }, { key: 'description', label: 'Description' },
      { key: 'rackBin', label: 'Rack & Bin' }, { key: 'attempt', label: 'Attempt', type: 'number' }, { key: 'counter', label: 'Counter' },
      { key: 'bookQty', label: 'Book', type: 'number' }, { key: 'countedQty', label: 'Counted', type: 'number' }, { key: 'shortQty', label: 'Short', type: 'number' },
      { key: 'submittedAt', label: 'Submitted', type: 'date' }, { key: 'itemStatus', label: 'Item status', type: 'status' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 's.location_id', 'ce.submitted_at');
      return {
        sql: `SELECT s.session_code session, m.mat_code matCode, m.description, sr.rack_bin rackBin, ce.attempt_no attempt, cu.username counter,
                ce.book_qty bookQty, ce.counted_qty countedQty, ce.short_qty shortQty, ce.submitted_at submittedAt, si.item_status itemStatus
              FROM count_entries ce JOIN session_items si ON si.session_item_id = ce.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id
              JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id JOIN users cu ON cu.user_id = ce.counter_id
             WHERE ${w} AND si.session_item_id IN (SELECT session_item_id FROM count_entries WHERE attempt_no > 1)
             ORDER BY s.session_id DESC, si.seq_no, ce.attempt_no`,
        params: p,
      };
    },
  },
  adjustments: {
    title: 'Stock adjustments', group: 'Differences', description: "Book balance changes that were asked for, and the Branch Manager's decision on each.",
    filters: ['location', 'dateRange', 'status'], statuses: ['PENDING', 'APPROVED', 'REJECTED'],
    columns: [
      { key: 'id', label: '#', type: 'number' }, { key: 'location', label: 'Location' }, { key: 'session', label: 'Stock count' }, { key: 'matCode', label: 'Mat Code' },
      { key: 'description', label: 'Description' }, { key: 'previousQty', label: 'Book before', type: 'number' }, { key: 'proposedQty', label: 'Adjusted to', type: 'number' },
      { key: 'changeValue', label: 'Value change (LKR)', type: 'money' }, { key: 'requestedBy', label: 'Proposed by' }, { key: 'decision', label: 'Decision', type: 'status' },
      { key: 'decidedBy', label: 'Decided by' }, { key: 'decidedAt', label: 'Decided', type: 'date' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 'ap.location_id', 'ap.requested_at');
      return {
        sql: `SELECT ap.approval_id id, l.location_code location, s.session_code session, m.mat_code matCode, m.description, ap.previous_qty previousQty,
                ap.proposed_qty proposedQty, ROUND((ap.proposed_qty - ap.previous_qty) * d.unit_price, 2) changeValue, ru.full_name requestedBy,
                ap.decision, du.full_name decidedBy, ap.decided_at decidedAt
              FROM approvals ap JOIN discrepancies d ON d.discrepancy_id = ap.discrepancy_id JOIN session_items si ON si.session_item_id = d.session_item_id
              JOIN stock_count_sessions s ON s.session_id = si.session_id JOIN locations l ON l.location_id = ap.location_id
              JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
              JOIN users ru ON ru.user_id = ap.requested_by LEFT JOIN users du ON du.user_id = ap.decided_by
             WHERE ${w} ${f.status ? 'AND ap.decision = ?' : ''} ORDER BY ap.approval_id DESC`,
        params: f.status ? [...p, f.status] : p,
      };
    },
  },
  'location-summary': {
    title: 'Store summary', group: 'Stores', description: 'Number of materials, book value and open differences for every store.',
    filters: ['location'],
    columns: [
      { key: 'location', label: 'Location' }, { key: 'type', label: 'Type' }, { key: 'sloc', label: 'SLoc' }, { key: 'store', label: 'Store' },
      { key: 'records', label: 'Stock records', type: 'number' }, { key: 'bookValue', label: 'Book value (LKR)', type: 'money' },
      { key: 'openItems', label: 'In open counts', type: 'number' }, { key: 'openDisc', label: 'Open differences', type: 'number' },
      { key: 'lastCounted', label: 'Last counted', type: 'date' },
    ],
    build: (u, f) => {
      const { w, p } = where(u, f, 'l.location_id');
      return {
        sql: `SELECT CONCAT(l.location_code,' ',l.location_name) location, l.location_type type, st.sloc_code sloc, st.store_name store,
                COUNT(sr.stock_record_id) records, COALESCE(SUM(sr.book_balance * sr.unit_price),0) bookValue,
                (SELECT COUNT(*) FROM session_items si JOIN stock_records x ON x.stock_record_id = si.stock_record_id WHERE x.store_id = st.store_id AND si.active_lock IS NOT NULL) openItems,
                (SELECT COUNT(*) FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_records x ON x.stock_record_id = si.stock_record_id WHERE x.store_id = st.store_id AND d.status <> 'RESOLVED') openDisc,
                (SELECT MAX(ce.submitted_at) FROM count_entries ce JOIN session_items si ON si.session_item_id = ce.session_item_id JOIN stock_records x ON x.stock_record_id = si.stock_record_id WHERE x.store_id = st.store_id) lastCounted
              FROM stores st JOIN locations l ON l.location_id = st.location_id LEFT JOIN stock_records sr ON sr.store_id = st.store_id
             WHERE ${w} GROUP BY st.store_id ORDER BY l.location_code, st.sloc_code`,
        params: p,
      };
    },
  },
  'counter-activity': {
    title: 'Counter performance', group: 'Stock counts', permission: 'counter.issue', description: 'How much each Counter counted and how often their first count matched the book.',
    filters: ['dateRange'],
    columns: [
      { key: 'username', label: 'Username' }, { key: 'fullName', label: 'Name' }, { key: 'status', label: 'Account', type: 'status' },
      { key: 'assignments', label: 'Assignments', type: 'number' }, { key: 'submitted', label: 'Submitted', type: 'number' }, { key: 'overdue', label: 'Overdue', type: 'number' },
      { key: 'counts', label: 'Counts', type: 'number' }, { key: 'matches', label: 'Matched book', type: 'number' }, { key: 'accuracy', label: 'Match %', type: 'number' },
      { key: 'lastCount', label: 'Last count', type: 'date' },
    ],
    build: (_u, f) => {
      const p: unknown[] = [];
      let dw = '';
      if (f.from) { dw += ' AND ce.submitted_at >= ?'; p.push(f.from); }
      if (f.to) { dw += ' AND ce.submitted_at < DATE_ADD(?, INTERVAL 1 DAY)'; p.push(f.to); }
      return {
        sql: `SELECT u.username, u.full_name fullName, u.status,
                (SELECT COUNT(*) FROM count_assignments a WHERE a.counter_id = u.user_id) assignments,
                (SELECT COUNT(*) FROM count_assignments a WHERE a.counter_id = u.user_id AND a.status = 'SUBMITTED') submitted,
                (SELECT COUNT(*) FROM count_assignments a WHERE a.counter_id = u.user_id AND a.status = 'OVERDUE') overdue,
                COUNT(ce.count_id) counts, SUM(ce.counted_qty = ce.book_qty) matches,
                ROUND(100 * SUM(ce.counted_qty = ce.book_qty) / NULLIF(COUNT(ce.count_id),0), 1) accuracy, MAX(ce.submitted_at) lastCount
              FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER'
              LEFT JOIN count_entries ce ON ce.counter_id = u.user_id ${dw}
             GROUP BY u.user_id ORDER BY counts DESC`,
        params: p,
      };
    },
  },
  audit: {
    title: 'Activity log', group: 'Activity', permission: 'audit.view', description: 'Who did what in the system and when, including Counters.',
    filters: ['dateRange'],
    columns: [
      { key: 'loggedAt', label: 'When', type: 'date' }, { key: 'username', label: 'User' }, { key: 'action', label: 'Action' },
      { key: 'summary', label: 'Summary' }, { key: 'entity', label: 'Record' }, { key: 'ip', label: 'IP' },
    ],
    build: (_u, f) => {
      const p: unknown[] = [];
      let w = '1=1';
      if (f.from) { w += ' AND logged_at >= ?'; p.push(f.from); }
      if (f.to) { w += ' AND logged_at < DATE_ADD(?, INTERVAL 1 DAY)'; p.push(f.to); }
      return {
        sql: `SELECT logged_at loggedAt, username, action, summary, CONCAT_WS(' #', entity_type, entity_id) entity, ip_address ip
              FROM audit_logs WHERE ${w} ORDER BY audit_id DESC LIMIT 20000`,
        params: p,
      };
    },
  },
};

r.get('/reports', requirePerm('report.view'), (req, res) => {
  res.json(
    Object.entries(REPORTS)
      .filter(([, d]) => !d.permission || req.user!.permissions.has(d.permission))
      .map(([key, d]) => ({ key, title: d.title, description: d.description, group: d.group, filters: d.filters, statuses: d.statuses ?? [], columns: d.columns })),
  );
});

const fmt = (v: unknown, c: Col) => {
  if (v === null || v === undefined) return '';
  if (c.type === 'date') return new Date(v as string).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  if (c.type === 'money') return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (c.type === 'number') return Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 });
  return String(v);
};

r.get('/reports/:key', requirePerm('report.view'), async (req, res) => {
  const def = REPORTS[String(req.params.key)];
  if (!def) throw notFound('Report');
  if (def.permission && !req.user!.permissions.has(def.permission)) throw forbidden();
  const f: Filters = {
    locationId: Number(req.query.locationId) || undefined,
    sessionId: Number(req.query.sessionId) || undefined,
    from: str(req.query.from),
    to: str(req.query.to),
    status: str(req.query.status),
  };
  const { sql, params } = def.build(req.user!, f);
  const rows = await q<Record<string, unknown>>(sql, params);
  const format = String(req.query.format ?? 'json');
  if (format === 'json') return res.json({ title: def.title, columns: def.columns, rows });

  await audit(req.user!, { action: 'REPORT_EXPORT', entityType: 'report', entityId: String(req.params.key), summary: `Exported "${def.title}" (${format}, ${rows.length} rows)`, details: f }, undefined, req);
  const fname = `${req.params.key}_${new Date().toISOString().slice(0, 10)}`;
  if (format === 'pdf') {
    const cfg = await getConfig();
    const buf = await tablePdf({
      org: cfg.organization_name, title: def.title,
      subtitle: `${rows.length} rows${f.from || f.to ? ` · ${f.from ?? '…'} to ${f.to ?? '…'}` : ''}${f.status ? ` · ${f.status}` : ''}`,
      columns: def.columns.map((c) => ({ label: c.label, width: c.key === 'description' || c.key === 'summary' ? 3 : c.type === 'date' ? 1.6 : 1.1, align: c.type === 'number' || c.type === 'money' ? 'right' : 'left' })),
      rows: rows.map((row) => def.columns.map((c) => fmt(row[c.key], c))),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.pdf"`);
    return res.send(buf);
  }
  const xrows = rows.map((row) => Object.fromEntries(def.columns.map((c) => [c.key, c.type === 'date' && row[c.key] ? fmt(row[c.key], c) : row[c.key]])));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}.xlsx"`);
  res.send(tableXlsx(def.title, def.columns, xrows));
});

export default r;
