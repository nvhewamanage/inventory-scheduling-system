import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { exec, one } from '../db/pool';
import { AuthUser, authenticate, loadUser, signToken } from '../middleware/auth';
import { audit } from '../utils/audit';
import { HttpError, parse } from '../utils/http';

const r = Router();

// Simple guard against password guessing: after 6 wrong passwords in a row, that username is
// locked until 10 minutes after the last attempt. It's kept in memory, so restarting the API clears it.
const failures = new Map<string, { n: number; until: number }>();

export function publicUser(u: AuthUser) {
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: { id: u.roleId, code: u.roleCode, name: u.roleName },
    permissions: [...u.permissions].sort(),
    locationIds: u.locationIds,
    branchIds: u.branchIds,
    isTemporary: u.isTemporary,
    mustChangePassword: u.mustChangePassword,
    validUntil: u.validUntil,
  };
}

r.post('/login', async (req, res) => {
  const body = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body);
  const key = body.username.toLowerCase();
  const f = failures.get(key);
  if (f && f.n >= 6 && f.until > Date.now()) throw new HttpError(429, 'Too many failed attempts. Try again in a few minutes.');

  const row = await one<any>('SELECT user_id, username, password_hash FROM users WHERE username = ?', [body.username]);
  if (!row || !(await bcrypt.compare(body.password, row.password_hash))) {
    failures.set(key, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 10 * 60_000 });
    await audit(null, { action: 'LOGIN_FAILED', entityType: 'user', entityId: row?.user_id, summary: `Failed sign-in for "${body.username}"` }, undefined, req);
    throw new HttpError(401, 'Incorrect username or password');
  }
  failures.delete(key);
  const user = await loadUser(row.user_id); // also checks the account is active and, for a Counter, inside its login window
  await exec('UPDATE users SET last_login_at = NOW() WHERE user_id = ?', [user.id]);
  await audit(user, { action: 'LOGIN', entityType: 'user', entityId: user.id, summary: `${user.username} signed in` }, undefined, req);
  res.json({ token: signToken(user.id, user.validUntil ?? undefined), user: publicUser(user) });
});

r.get('/me', authenticate, async (req, res) => {
  res.json(publicUser(req.user!));
});

r.post('/change-password', authenticate, async (req, res) => {
  const body = parse(
    z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/[0-9]/, 'Include a number'),
    }),
    req.body,
  );
  const row = await one<any>('SELECT password_hash FROM users WHERE user_id = ?', [req.user!.id]);
  if (!(await bcrypt.compare(body.currentPassword, row.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  await exec('UPDATE users SET password_hash = ?, must_change_pw = 0 WHERE user_id = ?', [await bcrypt.hash(body.newPassword, 10), req.user!.id]);
  await audit(req.user!, { action: 'PASSWORD_CHANGE', entityType: 'user', entityId: req.user!.id, summary: `${req.user!.username} changed their password` }, undefined, req);
  res.json({ ok: true });
});

export default r;
