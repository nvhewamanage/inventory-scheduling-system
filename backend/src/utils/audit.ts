import { Request } from 'express';
import { Db, exec, pool, q } from '../db/pool';
import { AuthUser } from '../middleware/auth';

interface AuditInput {
  action: string;
  entityType?: string;
  entityId?: string | number;
  summary: string;
  details?: unknown;
}

/** Append an audit record. user = null means the system/scheduler did it. */
export async function audit(
  actor: AuthUser | { id: number; username: string } | null,
  a: AuditInput,
  db: Db = pool,
  req?: Request,
) {
  await exec(
    `INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, summary, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actor?.id ?? null,
      actor?.username ?? 'system',
      a.action,
      a.entityType ?? null,
      a.entityId != null ? String(a.entityId) : null,
      a.summary.slice(0, 255),
      a.details !== undefined ? JSON.stringify(a.details) : null,
      req?.ip ?? null,
    ],
    db,
  );
}

interface NotifyInput {
  type: string;
  title: string;
  message: string;
  link?: string;
}

export async function notify(userIds: number[], n: NotifyInput, db: Db = pool) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  const values = ids.map((id) => [id, n.type, n.title, n.message.slice(0, 500), n.link ?? null]);
  await db.query('INSERT INTO notifications (user_id, notif_type, title, message, link) VALUES ?', [values]);
}

/** Active users holding a given permission (optionally scoped to a location). */
export async function usersWithPermission(code: string, locationId?: number, db: Db = pool): Promise<number[]> {
  const rows = await q<{ user_id: number }>(
    `SELECT DISTINCT u.user_id FROM users u
       JOIN role_permissions rp ON rp.role_id = u.role_id
       JOIN permissions p ON p.permission_id = rp.permission_id AND p.permission_code = ?
      WHERE u.status = 'ACTIVE' AND u.is_temporary = 0
        AND (? IS NULL
             OR EXISTS (SELECT 1 FROM role_permissions rp2 JOIN permissions p2 ON p2.permission_id = rp2.permission_id
                         WHERE rp2.role_id = u.role_id AND p2.permission_code = 'scope.all')
             OR EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = u.user_id AND ul.location_id = ?))`,
    [code, locationId ?? null, locationId ?? null],
    db,
  );
  return rows.map((r) => r.user_id);
}

/** Users of a specific role code (e.g. FINANCE_MANAGER). */
export async function usersWithRole(roleCode: string, db: Db = pool): Promise<number[]> {
  const rows = await q<{ user_id: number }>(
    `SELECT u.user_id FROM users u JOIN roles r ON r.role_id = u.role_id WHERE r.role_code = ? AND u.status = 'ACTIVE'`,
    [roleCode],
    db,
  );
  return rows.map((r) => r.user_id);
}
