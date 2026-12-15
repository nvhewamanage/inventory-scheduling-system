import { Router } from 'express';
import { one, q } from '../db/pool';
import { requirePerm, scopeSql } from '../middleware/auth';

const r = Router();
const N = (v: unknown) => Number(v ?? 0);

/** Everything the staff dashboards show, limited to the branches the user can see. */
r.get('/dashboard/summary', requirePerm('dashboard.view'), async (req, res) => {
  const u = req.user!;
  const sc = scopeSql(u, 's.location_id');
  const scL = scopeSql(u, 'l.location_id');

  const [kpi, sessions, overdue, upcoming, byLocation, recent, discTop, approvals, resets, counters, trend] = await Promise.all([
    one<any>(
      `SELECT
         (SELECT COUNT(*) FROM stock_count_sessions s WHERE ${sc.sql} AND s.status IN ('DRAFT','ACTIVE','REVIEW')) AS openSessions,
         (SELECT COUNT(*) FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id WHERE ${sc.sql} AND a.status = 'ACTIVE') AS activeAssignments,
         (SELECT COUNT(*) FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id WHERE ${sc.sql} AND a.status = 'SCHEDULED') AS scheduledAssignments,
         (SELECT COUNT(*) FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id WHERE ${sc.sql} AND a.status = 'OVERDUE') AS overdueAssignments,
         (SELECT COUNT(*) FROM recount_requests rr JOIN session_items si ON si.session_item_id = rr.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE ${sc.sql} AND rr.status = 'PENDING') AS pendingRecounts,
         (SELECT COUNT(*) FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE ${sc.sql} AND d.status <> 'RESOLVED') AS openDiscrepancies,
         (SELECT COALESCE(SUM(ABS(d.value_difference)),0) FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE ${sc.sql} AND d.status <> 'RESOLVED') AS openDiscrepancyValue,
         (SELECT COUNT(*) FROM approvals ap WHERE ${sc.sql.replace(/s\.location_id/g, 'ap.location_id')} AND ap.decision = 'PENDING') AS pendingApprovals,
         (SELECT COUNT(*) FROM session_items si JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE ${sc.sql} AND s.status IN ('ACTIVE','REVIEW','DRAFT') AND si.item_status = 'COUNTED') AS awaitingVerification,
         (SELECT COUNT(*) FROM stock_records sr JOIN stores st ON st.store_id = sr.store_id JOIN locations l ON l.location_id = st.location_id WHERE ${scL.sql}) AS stockRecords,
         (SELECT COALESCE(SUM(sr.book_balance * sr.unit_price),0) FROM stock_records sr JOIN stores st ON st.store_id = sr.store_id JOIN locations l ON l.location_id = st.location_id WHERE ${scL.sql}) AS bookValue`,
      [...sc.params, ...sc.params, ...sc.params, ...sc.params, ...sc.params, ...sc.params, ...sc.params, ...sc.params, ...sc.params, ...scL.params, ...scL.params],
    ),
    q<any>(
      `SELECT s.session_id AS id, s.session_code AS code, s.session_name AS name, s.status, l.location_code AS locationCode, l.location_name AS locationName,
              s.started_at AS startedAt, s.scheduled_start_at AS scheduledStartAt, s.accountant_id AS accountantId,
              (SELECT full_name FROM users cu WHERE cu.user_id = s.created_by) AS createdBy,
              COUNT(si.session_item_id) AS total,
              SUM(si.item_status IN ('COUNTED','DISCREPANCY','RECOUNT','PENDING_APPROVAL','VERIFIED','ADJUSTED')) AS counted,
              SUM(si.item_status IN ('VERIFIED','ADJUSTED')) AS done,
              SUM(si.item_status IN ('DISCREPANCY','PENDING_APPROVAL')) AS discrepancies,
              SUM(si.item_status = 'RECOUNT') AS recounts,
              SUM(si.item_status = 'UNASSIGNED') AS unassigned,
              SUM(si.item_status = 'ASSIGNED') AS assigned,
              SUM(si.item_status = 'COUNTED') AS awaiting
         FROM stock_count_sessions s JOIN locations l ON l.location_id = s.location_id
         LEFT JOIN session_items si ON si.session_id = s.session_id
        WHERE ${sc.sql} AND s.status IN ('DRAFT','ACTIVE','REVIEW')
        GROUP BY s.session_id ORDER BY FIELD(s.status,'ACTIVE','REVIEW','DRAFT'), s.session_id DESC LIMIT 12`,
      sc.params,
    ),
    q(
      `SELECT a.assignment_id AS id, a.assignment_code AS code, a.deadline_at AS deadlineAt, a.status, u.username AS counter,
              s.session_id AS sessionId, s.session_code AS sessionCode,
              (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items,
              (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) AS drafted
         FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN users u ON u.user_id = a.counter_id
        WHERE ${sc.sql} AND (a.status = 'OVERDUE' OR (a.status = 'ACTIVE' AND a.deadline_at < DATE_ADD(NOW(), INTERVAL 1 DAY)))
        ORDER BY a.deadline_at LIMIT 10`,
      sc.params,
    ),
    q(
      `SELECT a.assignment_id AS id, a.assignment_code AS code, a.start_at AS startAt, a.deadline_at AS deadlineAt, u.username AS counter,
              s.session_id AS sessionId, s.session_code AS sessionCode, (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items
         FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN users u ON u.user_id = a.counter_id
        WHERE ${sc.sql} AND a.status = 'SCHEDULED' ORDER BY a.start_at LIMIT 8`,
      sc.params,
    ),
    q<any>(
      `SELECT l.location_id AS id, l.location_code AS code, l.location_name AS name, l.location_type AS type, l.status,
              (SELECT COUNT(*) FROM stores st WHERE st.location_id = l.location_id) AS stores,
              (SELECT COUNT(*) FROM stock_records sr JOIN stores st ON st.store_id = sr.store_id WHERE st.location_id = l.location_id) AS records,
              (SELECT COUNT(*) FROM stock_count_sessions s WHERE s.location_id = l.location_id AND s.status IN ('DRAFT','ACTIVE','REVIEW')) AS openSessions,
              (SELECT MAX(s.closed_at) FROM stock_count_sessions s WHERE s.location_id = l.location_id AND s.status = 'CLOSED') AS lastClosedAt,
              (SELECT COUNT(*) FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE s.location_id = l.location_id AND d.status <> 'RESOLVED') AS openDiscrepancies,
              (SELECT COALESCE(SUM(d.value_difference),0) FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE s.location_id = l.location_id AND d.status <> 'RESOLVED') AS netVarianceValue,
              (SELECT COUNT(*) FROM session_items si JOIN stock_count_sessions s ON s.session_id = si.session_id WHERE s.location_id = l.location_id AND si.item_status <> 'UNASSIGNED' AND si.attempts > 0) AS countedItems,
              (SELECT COUNT(*) FROM session_items si JOIN stock_count_sessions s ON s.session_id = si.session_id JOIN count_entries ce ON ce.session_item_id = si.session_item_id AND ce.attempt_no = 1 WHERE s.location_id = l.location_id AND ce.counted_qty = ce.book_qty) AS firstCountMatches
         FROM locations l WHERE ${scL.sql} ORDER BY FIELD(l.location_type,'PLANT','BRANCH','DEPOT'), l.location_code`,
      scL.params,
    ),
    q(
      `SELECT al.audit_id AS id, al.action, al.summary, al.username, al.logged_at AS loggedAt, al.entity_type AS entityType, al.entity_id AS entityId
         FROM audit_logs al
        WHERE al.action NOT IN ('LOGIN','LOGIN_FAILED')
        ORDER BY al.audit_id DESC LIMIT 12`,
    ),
    q(
      `SELECT d.discrepancy_id AS id, m.mat_code AS matCode, m.description, d.difference, d.value_difference AS valueDifference, d.status,
              s.session_id AS sessionId, s.session_code AS sessionCode, l.location_code AS locationCode, m.unit
         FROM discrepancies d JOIN session_items si ON si.session_item_id = d.session_item_id
         JOIN stock_count_sessions s ON s.session_id = si.session_id JOIN locations l ON l.location_id = s.location_id
         JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
        WHERE ${sc.sql} AND d.status <> 'RESOLVED' ORDER BY ABS(d.value_difference) DESC LIMIT 8`,
      sc.params,
    ),
    q(
      `SELECT ap.approval_id AS id, m.mat_code AS matCode, m.description, ap.previous_qty AS previousQty, ap.proposed_qty AS proposedQty,
              ROUND((ap.proposed_qty - ap.previous_qty) * d.unit_price, 2) AS changeValue, ap.requested_at AS requestedAt, ru.full_name AS requestedBy, l.location_code AS locationCode
         FROM approvals ap JOIN discrepancies d ON d.discrepancy_id = ap.discrepancy_id JOIN session_items si ON si.session_item_id = d.session_item_id
         JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
         JOIN users ru ON ru.user_id = ap.requested_by JOIN locations l ON l.location_id = ap.location_id
        WHERE ${scopeSql(u, 'ap.location_id').sql} AND ap.decision = 'PENDING' ORDER BY ap.approval_id LIMIT 8`,
      scopeSql(u, 'ap.location_id').params,
    ),
    u.permissions.has('counter.reset.authorize') || u.permissions.has('counter.reset.request')
      ? one<any>(`SELECT COUNT(*) n FROM credential_resets WHERE status = 'PENDING'`)
      : Promise.resolve({ n: 0 }),
    u.permissions.has('counter.issue')
      ? one<any>(
          `SELECT SUM(u.status = 'ACTIVE') AS active,
                  SUM(u.status = 'ACTIVE' AND c.valid_until < DATE_ADD(NOW(), INTERVAL 2 HOUR)) AS expiringSoon,
                  SUM(u.status = 'EXPIRED') AS expired
             FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER'
             LEFT JOIN counter_credentials c ON c.user_id = u.user_id AND c.status = 'ACTIVE'`,
        )
      : Promise.resolve(null),
    // counts submitted each day over the last 14 days
    q<any>(
      `SELECT DATE(ce.submitted_at) AS day, COUNT(*) AS counts, SUM(ce.counted_qty <> ce.book_qty) AS mismatches
         FROM count_entries ce JOIN session_items si ON si.session_item_id = ce.session_item_id
         JOIN stock_count_sessions s ON s.session_id = si.session_id
        WHERE ${sc.sql} AND ce.submitted_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
        GROUP BY DATE(ce.submitted_at) ORDER BY day`,
      sc.params,
    ),
  ]);

  const kpis = Object.fromEntries(Object.entries(kpi).map(([k, v]) => [k, N(v)]));
  res.json({
    kpis: { ...kpis, pendingResets: N(resets?.n) },
    counters: counters ? { active: N(counters.active), expiringSoon: N(counters.expiringSoon), expired: N(counters.expired) } : null,
    sessions: sessions.map((s) => ({ ...s, total: N(s.total), counted: N(s.counted), done: N(s.done), discrepancies: N(s.discrepancies), recounts: N(s.recounts), unassigned: N(s.unassigned), assigned: N(s.assigned), awaiting: N(s.awaiting) })),
    attention: overdue,
    upcoming,
    locations: byLocation.map((l) => ({
      ...l,
      firstCountAccuracy: N(l.countedItems) ? Math.round((N(l.firstCountMatches) / N(l.countedItems)) * 1000) / 10 : null,
    })),
    recentActivity: u.permissions.has('audit.view') || u.permissions.has('scope.all') ? recent : [],
    topDiscrepancies: discTop,
    pendingApprovals: approvals,
    trend: trend.map((t) => ({ day: t.day, counts: N(t.counts), mismatches: N(t.mismatches) })),
  });
});

export default r;
