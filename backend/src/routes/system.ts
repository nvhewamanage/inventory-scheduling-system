import { Router } from 'express';
import { z } from 'zod';
import { exec, one, q } from '../db/pool';
import { requirePerm } from '../middleware/auth';
import { audit } from '../utils/audit';
import { badRequest, notFound, paging, parse, str } from '../utils/http';
import { passwordRule } from './users';

const r = Router();

// ------------------------------------------------------------------ notifications (every signed-in user)
r.get('/notifications', async (req, res) => {
  const [rows, unread] = await Promise.all([
    q(
      `SELECT notification_id AS id, notif_type AS type, title, message, link, created_at AS createdAt, read_at AS readAt
         FROM notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 50`,
      [req.user!.id],
    ),
    one<any>('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', [req.user!.id]),
  ]);
  res.json({ rows, unread: unread.n });
});

r.post('/notifications/:id/read', async (req, res) => {
  await exec('UPDATE notifications SET read_at = NOW() WHERE notification_id = ? AND user_id = ? AND read_at IS NULL', [req.params.id, req.user!.id]);
  res.json({ ok: true });
});

r.post('/notifications/read-all', async (req, res) => {
  await exec('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [req.user!.id]);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ audit trail
r.get('/audit', requirePerm('audit.view'), async (req, res) => {
  let where = '1=1';
  const params: unknown[] = [];
  if (str(req.query.q)) { where += ' AND (summary LIKE ? OR username LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (str(req.query.action)) { where += ' AND action = ?'; params.push(req.query.action); }
  if (str(req.query.entityType)) { where += ' AND entity_type = ?'; params.push(req.query.entityType); }
  if (str(req.query.entityId)) { where += ' AND entity_id = ?'; params.push(req.query.entityId); }
  if (str(req.query.username)) { where += ' AND username = ?'; params.push(req.query.username); }
  if (str(req.query.from)) { where += ' AND logged_at >= ?'; params.push(req.query.from); }
  if (str(req.query.to)) { where += ' AND logged_at < DATE_ADD(?, INTERVAL 1 DAY)'; params.push(req.query.to); }
  const { page, pageSize, offset } = paging(req.query, 50, 500);
  const [rows, total, actions] = await Promise.all([
    q(
      `SELECT audit_id AS id, user_id AS userId, username, action, entity_type AS entityType, entity_id AS entityId, summary, details,
              ip_address AS ip, logged_at AS loggedAt
         FROM audit_logs WHERE ${where} ORDER BY audit_id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    ),
    one<any>(`SELECT COUNT(*) n FROM audit_logs WHERE ${where}`, params),
    q<any>('SELECT DISTINCT action FROM audit_logs ORDER BY action'),
  ]);
  res.json({ rows, total: total.n, page, pageSize, actions: actions.map((a) => a.action) });
});

// ------------------------------------------------------------------ system configuration
r.get('/config', requirePerm('config.manage', 'session.view'), async (req, res) => {
  const rows = await q<any>(
    `SELECT c.config_key AS \`key\`, c.config_value AS value, c.value_type AS type, c.description, c.updated_at AS updatedAt, u.full_name AS updatedBy
       FROM system_config c LEFT JOIN users u ON u.user_id = c.updated_by ORDER BY c.config_key`,
  );
  // The default password is only shown to people who manage settings.
  const canManage = req.user!.permissions.has('config.manage');
  res.json(canManage ? rows : rows.filter((c) => c.key !== 'default_password'));
});

r.put('/config/:key', requirePerm('config.manage'), async (req, res) => {
  const b = parse(z.object({ value: z.string().trim().min(1).max(255) }), req.body);
  const c = await one<any>('SELECT * FROM system_config WHERE config_key = ?', [req.params.key]);
  if (!c) throw notFound('Setting');
  if (c.value_type === 'INT' && !/^\d+$/.test(b.value)) throw badRequest('Must be a whole number');
  if (c.value_type === 'DECIMAL' && isNaN(Number(b.value))) throw badRequest('Must be a number');
  if (c.value_type === 'BOOL' && !['true', 'false'].includes(b.value)) throw badRequest('Must be true or false');
  if (c.config_key === 'max_count_attempts' && !['2', '3'].includes(b.value)) throw badRequest('Maximum count attempts must be 2 or 3');
  if (c.config_key === 'default_password') {
    const ok = passwordRule.safeParse(b.value);
    if (!ok.success) throw badRequest(ok.error.issues[0].message);
  }
  await exec('UPDATE system_config SET config_value = ?, updated_by = ? WHERE config_key = ?', [b.value, req.user!.id, c.config_key]);
  await audit(req.user!, { action: 'CONFIG_UPDATE', entityType: 'config', entityId: c.config_key, summary: c.config_key === 'default_password' ? 'Changed the default password' : `Changed ${c.config_key}: ${c.config_value} → ${b.value}` }, undefined, req);
  res.json({ ok: true });
});

export default r;
