import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { exec, inList, one, q, tx, type Db } from '../db/pool';
import { requirePerm } from '../middleware/auth';
import { audit, notify, usersWithPermission } from '../utils/audit';
import { getConfig } from '../utils/config';
import { badRequest, conflict, forbidden, notFound, parse, str } from '../utils/http';

const r = Router();

export const FALLBACK_DEFAULT_PASSWORD = 'Cpstl@2027';

/** The shared starting password for new accounts and resets (Settings › Default password). */
export async function defaultPassword() {
  const cfg = await getConfig();
  return cfg.default_password || FALLBACK_DEFAULT_PASSWORD;
}

r.get('/default-password', requirePerm('user.manage', 'counter.issue', 'counter.reset.authorize'), async (_req, res) => {
  res.json({ password: await defaultPassword() });
});

// ------------------------------------------------------------------ staff users
r.get('/users', requirePerm('user.manage'), async (req, res) => {
  const params: unknown[] = [];
  let where = '1=1';
  if (str(req.query.role)) { where += ' AND r.role_code = ?'; params.push(req.query.role); }
  if (str(req.query.status)) { where += ' AND u.status = ?'; params.push(req.query.status); }
  if (str(req.query.q)) { where += ' AND (u.username LIKE ? OR u.full_name LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.includeCounters !== '1') where += " AND r.role_code <> 'COUNTER'";
  const rows = await q<any>(
    `SELECT u.user_id AS id, u.username, u.full_name AS fullName, u.designation, u.phone, u.email, u.status,
            u.is_temporary AS isTemporary, u.last_login_at AS lastLoginAt, u.created_at AS createdAt,
            r.role_code AS roleCode, r.role_name AS roleName,
            (SELECT GROUP_CONCAT(ul.location_id) FROM user_locations ul WHERE ul.user_id = u.user_id) AS locationIds
       FROM users u JOIN roles r ON r.role_id = u.role_id WHERE ${where}
      ORDER BY r.role_id, u.full_name`,
    params,
  );
  res.json(rows.map((u) => ({ ...u, isTemporary: !!u.isTemporary, locationIds: u.locationIds ? u.locationIds.split(',').map(Number) : [] })));
});

const userSchema = z.object({
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, dot, dash, underscore only'),
  fullName: z.string().trim().max(120).default(''),
  roleCode: z.string(),
  designation: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().max(120).optional().nullable().or(z.literal('')),
  locationIds: z.array(z.number().int()).default([]),
  status: z.enum(['ACTIVE', 'DISABLED']).default('ACTIVE'),
});

/** The System Administrator account carries no personal name; everyone else needs one. */
const ADMIN_NAME = 'System Administrator';
function displayName(b: { roleCode: string; fullName: string }) {
  if (b.roleCode === 'HEAD') return ADMIN_NAME;
  if (b.fullName.length < 2) throw badRequest('Enter the full name (at least 2 characters)');
  return b.fullName;
}

async function roleId(code: string) {
  const role = await one<any>('SELECT role_id FROM roles WHERE role_code = ?', [code]);
  if (!role) throw badRequest('Unknown role');
  if (code === 'COUNTER') throw badRequest('Create Counters from the Counters page (temporary credentials)');
  return role.role_id as number;
}

/** Same rule as the self-service change-password screen. */
export const passwordRule = z.string().min(8, 'Password must be at least 8 characters').regex(/[A-Za-z]/, 'Password must include a letter').regex(/[0-9]/, 'Password must include a number').max(100);

r.post('/users', requirePerm('user.manage'), async (req, res) => {
  const b = parse(userSchema.extend({ password: passwordRule.optional(), mustChangePassword: z.boolean().default(true) }), req.body);
  const rid = await roleId(b.roleCode);
  const fullName = displayName(b);
  const usedDefault = !b.password;
  const password = b.password ?? (await defaultPassword());
  const id = await tx(async (conn) => {
    const x = await exec(
      `INSERT INTO users (role_id, username, full_name, designation, phone, email, password_hash, must_change_pw, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [rid, b.username, fullName, b.designation ?? null, b.phone ?? null, b.email || null, await bcrypt.hash(password, 10), usedDefault || b.mustChangePassword ? 1 : 0, b.status, req.user!.id],
      conn,
    );
    if (b.locationIds.length) await conn.query('INSERT INTO user_locations (user_id, location_id) VALUES ?', [b.locationIds.map((l) => [x.insertId, l])]);
    await audit(req.user!, { action: 'USER_CREATE', entityType: 'user', entityId: x.insertId, summary: `Created ${b.roleCode} account ${b.username}`, details: { locationIds: b.locationIds, passwordSetBy: usedDefault ? 'default' : 'administrator' } }, conn, req);
    return x.insertId;
  });
  res.status(201).json({ id, usedDefault, temporaryPassword: usedDefault ? password : undefined });
});

r.put('/users/:id', requirePerm('user.manage'), async (req, res) => {
  const b = parse(userSchema, req.body);
  const id = Number(req.params.id);
  const before = await one<any>('SELECT u.*, r.role_code FROM users u JOIN roles r ON r.role_id = u.role_id WHERE user_id = ?', [id]);
  if (!before) throw notFound('User');
  if (before.role_code === 'COUNTER') throw badRequest('Manage Counters from the Counters page');
  if (id === req.user!.id && (b.status !== 'ACTIVE' || b.roleCode !== before.role_code)) throw forbidden('You cannot disable or change the role of your own account');
  const rid = await roleId(b.roleCode);
  const fullName = displayName(b);
  await tx(async (conn) => {
    await exec(
      'UPDATE users SET role_id = ?, username = ?, full_name = ?, designation = ?, phone = ?, email = ?, status = ? WHERE user_id = ?',
      [rid, b.username, fullName, b.designation ?? null, b.phone ?? null, b.email || null, b.status, id],
      conn,
    );
    await exec('DELETE FROM user_locations WHERE user_id = ?', [id], conn);
    if (b.locationIds.length) await conn.query('INSERT INTO user_locations (user_id, location_id) VALUES ?', [b.locationIds.map((l) => [id, l])]);
    await audit(req.user!, {
      action: 'USER_UPDATE', entityType: 'user', entityId: id, summary: `Updated account ${b.username}`,
      details: { roleFrom: before.role_code, roleTo: b.roleCode, statusFrom: before.status, statusTo: b.status, locationIds: b.locationIds },
    }, conn, req);
  });
  res.json({ ok: true });
});

r.post('/users/:id/reset-password', requirePerm('user.manage'), async (req, res) => {
  const u = await one<any>('SELECT u.username, r.role_code FROM users u JOIN roles r ON r.role_id = u.role_id WHERE user_id = ?', [req.params.id]);
  if (!u) throw notFound('User');
  if (u.role_code === 'COUNTER') throw badRequest('Counter passwords are reset through the authorized reset workflow');
  const password = await defaultPassword();
  await exec('UPDATE users SET password_hash = ?, must_change_pw = 1 WHERE user_id = ?', [await bcrypt.hash(password, 10), req.params.id]);
  await audit(req.user!, { action: 'PASSWORD_RESET', entityType: 'user', entityId: String(req.params.id), summary: `Reset password for ${u.username}` }, undefined, req);
  res.json({ temporaryPassword: password });
});

// ------------------------------------------------------------------ roles & permissions
r.get('/roles', requirePerm('user.manage', 'role.manage'), async (_req, res) => {
  const roles = await q<any>(
    `SELECT r.role_id AS id, r.role_code AS code, r.role_name AS name, r.description,
            (SELECT COUNT(*) FROM users u WHERE u.role_id = r.role_id AND u.status = 'ACTIVE') AS activeUsers,
            (SELECT GROUP_CONCAT(p.permission_code) FROM role_permissions rp JOIN permissions p ON p.permission_id = rp.permission_id WHERE rp.role_id = r.role_id) AS perms
       FROM roles r ORDER BY r.role_id`,
  );
  const permissions = await q('SELECT permission_code AS code, module, description FROM permissions ORDER BY permission_id');
  res.json({ roles: roles.map((x) => ({ ...x, permissions: x.perms ? x.perms.split(',') : [], perms: undefined })), permissions });
});

r.put('/roles/:id/permissions', requirePerm('role.manage'), async (req, res) => {
  const b = parse(z.object({ permissions: z.array(z.string()) }), req.body);
  const role = await one<any>('SELECT * FROM roles WHERE role_id = ?', [req.params.id]);
  if (!role) throw notFound('Role');
  if (role.role_code === 'HEAD' && !['role.manage', 'user.manage'].every((p) => b.permissions.includes(p))) {
    throw conflict('The Head role must keep user and role management (prevents lock-out)');
  }
  if (role.role_code === 'COUNTER' && b.permissions.some((p) => p !== 'count.submit')) {
    throw conflict('Counter accounts are temporary and may only submit counts');
  }
  const before = await q<any>('SELECT p.permission_code FROM role_permissions rp JOIN permissions p USING (permission_id) WHERE rp.role_id = ?', [role.role_id]);
  await tx(async (conn) => {
    await exec('DELETE FROM role_permissions WHERE role_id = ?', [role.role_id], conn);
    if (b.permissions.length) {
      await exec(
        `INSERT INTO role_permissions (role_id, permission_id) SELECT ?, permission_id FROM permissions WHERE permission_code IN (${inList(b.permissions)})`,
        [role.role_id, ...b.permissions],
        conn,
      );
    }
    await audit(req.user!, {
      action: 'ROLE_PERMISSIONS_UPDATE', entityType: 'role', entityId: role.role_id, summary: `Changed permissions of ${role.role_name}`,
      details: { before: before.map((x) => x.permission_code), after: b.permissions },
    }, conn, req);
  });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ counters (temporary accounts)
r.get('/counters', requirePerm('counter.issue', 'assignment.manage', 'counter.reset.request', 'counter.reset.authorize'), async (req, res) => {
  const rows = await q<any>(
    `SELECT u.user_id AS id, u.username, u.full_name AS fullName, u.phone, u.status, u.last_login_at AS lastLoginAt, u.created_at AS createdAt,
            c.valid_from AS validFrom, c.valid_until AS validUntil, c.status AS credentialStatus,
            (SELECT COUNT(*) FROM count_assignments a WHERE a.counter_id = u.user_id AND a.status IN ('ACTIVE','OVERDUE','SCHEDULED')) AS openAssignments,
            (SELECT COUNT(*) FROM count_assignments a WHERE a.counter_id = u.user_id) AS totalAssignments,
            (SELECT COUNT(*) FROM count_entries ce WHERE ce.counter_id = u.user_id) AS countsSubmitted,
            (SELECT COUNT(*) FROM credential_resets cr WHERE cr.user_id = u.user_id AND cr.status = 'PENDING') AS pendingResets
       FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER'
       LEFT JOIN counter_credentials c ON c.credential_id = (SELECT MAX(credential_id) FROM counter_credentials WHERE user_id = u.user_id)
      ${req.query.active === '1' ? "WHERE u.status = 'ACTIVE'" : ''}
      ORDER BY u.status = 'ACTIVE' DESC, u.username`,
  );
  res.json(rows);
});

const windowSchema = z.object({
  validFrom: z.coerce.date().optional(),
  validUntil: z.coerce.date().optional(),
});

async function defaultWindow(b: { validFrom?: Date; validUntil?: Date }) {
  const cfg = await getConfig();
  const from = b.validFrom ?? new Date();
  const until = b.validUntil ?? new Date(from.getTime() + cfg.counter_default_validity_hours * 3600_000);
  if (until <= from) throw badRequest('"Valid until" must be after "valid from"');
  if (until <= new Date()) throw badRequest('"Valid until" must be in the future');
  if (until.getTime() - from.getTime() > 31 * 24 * 3600_000) throw badRequest('Temporary credentials can be valid for at most 31 days');
  return { from, until };
}

r.post('/counters', requirePerm('counter.issue'), async (req, res) => {
  const b = parse(
    windowSchema.extend({
      fullName: z.string().trim().min(2).max(120),
      username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/).optional(),
      phone: z.string().trim().max(30).optional().nullable(),
      password: passwordRule.optional(),
    }),
    req.body,
  );
  const { from, until } = await defaultWindow(b);
  const role = await one<any>("SELECT role_id FROM roles WHERE role_code = 'COUNTER'");
  const usedDefault = !b.password;
  const password = b.password ?? (await defaultPassword());
  const result = await tx(async (conn) => {
    let username = b.username;
    if (!username) {
      const n = await one<any>("SELECT COUNT(*) n FROM users WHERE username LIKE 'counter\\_%'", [], conn);
      username = `counter_${String(n.n + 1).padStart(3, '0')}`;
      while (await one('SELECT 1 FROM users WHERE username = ?', [username], conn)) username = `counter_${crypto.randomInt(100, 9999)}`;
    }
    const x = await exec(
      `INSERT INTO users (role_id, username, full_name, phone, password_hash, is_temporary, created_by) VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [role.role_id, username, b.fullName, b.phone ?? null, await bcrypt.hash(password, 10), req.user!.id],
      conn,
    );
    await exec('INSERT INTO counter_credentials (user_id, valid_from, valid_until, issued_by) VALUES (?, ?, ?, ?)', [x.insertId, from, until, req.user!.id], conn);
    await audit(req.user!, {
      action: 'CREDENTIAL_ISSUE', entityType: 'user', entityId: x.insertId,
      summary: `Issued temporary login ${username} (${b.fullName}) valid until ${until.toLocaleString()}`,
    }, conn, req);
    return { id: x.insertId, username };
  });
  res.status(201).json({ ...result, usedDefault, temporaryPassword: usedDefault ? password : undefined, validFrom: from, validUntil: until });
});

/** Extend / re-issue the validity window (re-activates an expired Counter; history kept). */
r.post('/counters/:id/credentials', requirePerm('counter.issue'), async (req, res) => {
  const b = parse(windowSchema, req.body);
  const { from, until } = await defaultWindow(b);
  const id = Number(req.params.id);
  const u = await one<any>("SELECT u.username, u.status FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER' WHERE u.user_id = ?", [id]);
  if (!u) throw notFound('Counter');
  await tx(async (conn) => {
    await exec(`UPDATE counter_credentials SET status = 'SUPERSEDED', closed_at = NOW() WHERE user_id = ? AND status = 'ACTIVE'`, [id], conn);
    await exec('INSERT INTO counter_credentials (user_id, valid_from, valid_until, issued_by) VALUES (?, ?, ?, ?)', [id, from, until, req.user!.id], conn);
    await exec(`UPDATE users SET status = 'ACTIVE' WHERE user_id = ?`, [id], conn);
    await audit(req.user!, { action: 'CREDENTIAL_EXTEND', entityType: 'user', entityId: id, summary: `${u.username} login valid ${from.toLocaleString()} – ${until.toLocaleString()}` }, conn, req);
  });
  res.json({ ok: true, validFrom: from, validUntil: until });
});

r.post('/counters/:id/revoke', requirePerm('counter.issue'), async (req, res) => {
  const id = Number(req.params.id);
  const u = await one<any>("SELECT u.username FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER' WHERE u.user_id = ?", [id]);
  if (!u) throw notFound('Counter');
  const open = await one<any>(`SELECT COUNT(*) n FROM count_assignments WHERE counter_id = ? AND status IN ('ACTIVE','SCHEDULED')`, [id]);
  if (open.n > 0) throw conflict(`${u.username} still has ${open.n} active or scheduled assignment(s). Cancel or reassign them first.`);
  await tx(async (conn) => {
    await exec(`UPDATE counter_credentials SET status = 'REVOKED', closed_at = NOW() WHERE user_id = ? AND status = 'ACTIVE'`, [id], conn);
    await exec(`UPDATE users SET status = 'DISABLED' WHERE user_id = ?`, [id], conn);
    await audit(req.user!, { action: 'CREDENTIAL_REVOKE', entityType: 'user', entityId: id, summary: `Revoked temporary login ${u.username}` }, conn, req);
  });
  res.json({ ok: true });
});

r.get('/counters/:id/history', requirePerm('counter.issue', 'assignment.manage'), async (req, res) => {
  const id = Number(req.params.id);
  const [credentials, assignments, resets] = await Promise.all([
    q(`SELECT c.credential_id AS id, c.valid_from AS validFrom, c.valid_until AS validUntil, c.status, c.issued_at AS issuedAt, c.closed_at AS closedAt, u.full_name AS issuedBy
         FROM counter_credentials c JOIN users u ON u.user_id = c.issued_by WHERE c.user_id = ? ORDER BY c.credential_id DESC`, [id]),
    q(`SELECT a.assignment_id AS id, a.assignment_code AS code, a.assignment_type AS type, a.status, a.start_at AS startAt, a.deadline_at AS deadlineAt,
              a.submitted_at AS submittedAt, s.session_code AS sessionCode, (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items
         FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id WHERE a.counter_id = ? ORDER BY a.assignment_id DESC`, [id]),
    q(`SELECT cr.reset_id AS id, cr.reason, cr.status, cr.requested_at AS requestedAt, cr.authorized_at AS authorizedAt, rq.full_name AS requestedBy, au.full_name AS authorizedBy
         FROM credential_resets cr JOIN users rq ON rq.user_id = cr.requested_by LEFT JOIN users au ON au.user_id = cr.authorized_by
        WHERE cr.user_id = ? ORDER BY cr.reset_id DESC`, [id]),
  ]);
  res.json({ credentials, assignments, resets });
});

// ------------------------------------------------------------------ counter password resets
r.get('/credential-resets', requirePerm('counter.reset.request', 'counter.reset.authorize'), async (req, res) => {
  const status = str(req.query.status);
  const rows = await q(
    `SELECT cr.reset_id AS id, cr.user_id AS counterId, c.username AS counterUsername, c.full_name AS counterName, cr.reason, cr.status,
            cr.requested_at AS requestedAt, rq.full_name AS requestedBy, cr.requested_by AS requestedById,
            cr.authorized_at AS authorizedAt, au.full_name AS authorizedBy, cr.remarks
       FROM credential_resets cr JOIN users c ON c.user_id = cr.user_id JOIN users rq ON rq.user_id = cr.requested_by
       LEFT JOIN users au ON au.user_id = cr.authorized_by
      ${status ? 'WHERE cr.status = ?' : ''} ORDER BY cr.status = 'PENDING' DESC, cr.reset_id DESC LIMIT 200`,
    status ? [status] : [],
  );
  res.json(rows);
});

r.post('/credential-resets', requirePerm('counter.reset.request'), async (req, res) => {
  const b = parse(z.object({ counterId: z.number().int(), reason: z.string().trim().min(3).max(255) }), req.body);
  const u = await one<any>("SELECT u.username FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER' WHERE u.user_id = ?", [b.counterId]);
  if (!u) throw notFound('Counter');
  const dup = await one("SELECT 1 FROM credential_resets WHERE user_id = ? AND status = 'PENDING'", [b.counterId]);
  if (dup) throw conflict('A reset for this Counter is already awaiting authorization');
  const x = await exec('INSERT INTO credential_resets (user_id, requested_by, reason) VALUES (?, ?, ?)', [b.counterId, req.user!.id, b.reason]);
  await audit(req.user!, { action: 'RESET_REQUEST', entityType: 'user', entityId: b.counterId, summary: `Requested password reset for ${u.username}: ${b.reason}` }, undefined, req);
  const authorizers = await usersWithPermission('counter.reset.authorize');
  await notify(authorizers.filter((a) => a !== req.user!.id), {
    type: 'RESET_REQUEST', title: 'Counter password reset requested',
    message: `${req.user!.fullName} requested a reset for ${u.username}: ${b.reason}`, link: '/counters?tab=resets',
  });
  res.status(201).json({ id: x.insertId });
});

/** Sets the Counter's new password. Runs on the caller's transaction: a separate connection would wait
 *  on the locks that transaction already holds (credential_resets references users) and time out. */
async function applyReset(counterId: number, conn: Db) {
  const password = await defaultPassword();
  await exec('UPDATE users SET password_hash = ? WHERE user_id = ?', [await bcrypt.hash(password, 10), counterId], conn);
  return password;
}

r.post('/credential-resets/:id/decide', requirePerm('counter.reset.authorize'), async (req, res) => {
  const b = parse(z.object({ decision: z.enum(['APPROVED', 'REJECTED']), remarks: z.string().max(255).optional() }), req.body);
  const cr = await one<any>('SELECT cr.*, u.username FROM credential_resets cr JOIN users u ON u.user_id = cr.user_id WHERE reset_id = ?', [req.params.id]);
  if (!cr) throw notFound('Reset request');
  if (cr.status !== 'PENDING') throw conflict('Already decided');
  if (cr.requested_by === req.user!.id) throw forbidden('A reset must be authorized by someone other than the requester');
  let password: string | undefined;
  await tx(async (conn) => {
    await exec('UPDATE credential_resets SET status = ?, authorized_by = ?, authorized_at = NOW(), remarks = ? WHERE reset_id = ?', [b.decision, req.user!.id, b.remarks ?? null, cr.reset_id], conn);
    if (b.decision === 'APPROVED') password = await applyReset(cr.user_id, conn);
    await audit(req.user!, { action: b.decision === 'APPROVED' ? 'RESET_AUTHORIZE' : 'RESET_REJECT', entityType: 'user', entityId: cr.user_id, summary: `Password reset for ${cr.username} ${b.decision.toLowerCase()}` }, conn, req);
    await notify([cr.requested_by], { type: 'RESET_DECIDED', title: `Reset ${b.decision.toLowerCase()}`, message: `Password reset for ${cr.username} was ${b.decision.toLowerCase()} by ${req.user!.fullName}.` }, conn);
  });
  res.json({ ok: true, temporaryPassword: password, username: cr.username });
});

/** Finance Manager / Head resetting directly: recorded as a self-authorized reset. */
r.post('/counters/:id/reset-password', requirePerm('counter.reset.authorize'), async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(3).max(255) }), req.body);
  const id = Number(req.params.id);
  const u = await one<any>("SELECT u.username FROM users u JOIN roles r ON r.role_id = u.role_id AND r.role_code = 'COUNTER' WHERE u.user_id = ?", [id]);
  if (!u) throw notFound('Counter');
  let password = '';
  await tx(async (conn) => {
    await exec(`INSERT INTO credential_resets (user_id, requested_by, reason, status, authorized_by, authorized_at) VALUES (?, ?, ?, 'APPROVED', ?, NOW())`, [id, req.user!.id, b.reason, req.user!.id], conn);
    password = await applyReset(id, conn);
    await audit(req.user!, { action: 'RESET_AUTHORIZE', entityType: 'user', entityId: id, summary: `Directly reset password for ${u.username}: ${b.reason}` }, conn, req);
  });
  res.json({ ok: true, temporaryPassword: password, username: u.username });
});

export default r;
