import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { one, q } from '../db/pool';
import { forbidden, HttpError } from '../utils/http';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isTemporary: boolean;
  mustChangePassword: boolean;
  permissions: Set<string>;
  /** null means the user sees every location */
  locationIds: number[] | null;
  /** Branches the user is linked to in user_locations. Filled in even for company-wide roles. */
  branchIds: number[];
  validUntil: Date | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(userId: number, expiresAt?: Date) {
  const maxSeconds = env.jwtExpiresHours * 3600;
  let seconds = maxSeconds;
  if (expiresAt) seconds = Math.max(60, Math.min(maxSeconds, Math.floor((expiresAt.getTime() - Date.now()) / 1000)));
  return jwt.sign({ sub: String(userId) }, env.jwtSecret, { expiresIn: seconds });
}

/** Active credential window for a temporary account, if any. */
export async function activeCredential(userId: number) {
  return one<{ credential_id: number; valid_from: Date; valid_until: Date }>(
    `SELECT credential_id, valid_from, valid_until FROM counter_credentials
      WHERE user_id = ? AND status = 'ACTIVE' ORDER BY credential_id DESC LIMIT 1`,
    [userId],
  );
}

export async function loadUser(userId: number): Promise<AuthUser> {
  const u = await one<any>(
    `SELECT u.user_id, u.username, u.full_name, u.status, u.is_temporary, u.must_change_pw,
            r.role_id, r.role_code, r.role_name
       FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = ?`,
    [userId],
  );
  if (!u) throw new HttpError(401, 'Account not found');
  if (u.status !== 'ACTIVE') throw new HttpError(401, `Account is ${u.status.toLowerCase()}`);

  let validUntil: Date | null = null;
  if (u.is_temporary) {
    const cred = await activeCredential(u.user_id);
    const now = new Date();
    if (!cred) throw new HttpError(401, 'Temporary credentials have expired');
    if (cred.valid_from > now) throw new HttpError(401, `Login becomes valid at ${cred.valid_from.toLocaleString()}`);
    if (cred.valid_until <= now) throw new HttpError(401, 'Temporary credentials have expired');
    validUntil = cred.valid_until;
  }

  const perms = await q<{ permission_code: string }>(
    `SELECT p.permission_code FROM role_permissions rp JOIN permissions p ON p.permission_id = rp.permission_id
      WHERE rp.role_id = ?`,
    [u.role_id],
  );
  const permissions = new Set(perms.map((p) => p.permission_code));
  const locs = await q<{ location_id: number }>('SELECT location_id FROM user_locations WHERE user_id = ?', [u.user_id]);
  const branchIds = locs.map((l) => l.location_id);
  const locationIds: number[] | null = permissions.has('scope.all') ? null : branchIds;
  return {
    id: u.user_id,
    username: u.username,
    fullName: u.full_name,
    roleId: u.role_id,
    roleCode: u.role_code,
    roleName: u.role_name,
    isTemporary: !!u.is_temporary,
    mustChangePassword: !!u.must_change_pw,
    permissions,
    locationIds,
    branchIds,
    validUntil,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : (req.query.token as string | undefined);
  if (!token) return next(new HttpError(401, 'Not signed in'));
  try {
    const payload = jwt.verify(token, env.jwtSecret) as { sub: string };
    req.user = await loadUser(Number(payload.sub));
    next();
  } catch (e) {
    if (e instanceof HttpError) return next(e);
    next(new HttpError(401, 'Session expired, please sign in again'));
  }
}

/** Require at least one of the given permissions. */
export const requirePerm =
  (...codes: string[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not signed in'));
    if (codes.some((c) => req.user!.permissions.has(c))) return next();
    next(forbidden());
  };

export const can = (user: AuthUser, code: string) => user.permissions.has(code);

/** Throws 403 if the user may not act on this location. */
export function assertLocation(user: AuthUser, locationId: number) {
  if (user.locationIds && !user.locationIds.includes(Number(locationId))) {
    throw forbidden('This location is outside your scope');
  }
}

/** SQL fragment restricting a location column to the user's scope. */
export function scopeSql(user: AuthUser, column: string): { sql: string; params: number[] } {
  if (!user.locationIds) return { sql: '1=1', params: [] };
  // No branch: match nothing. Not '1=0': MySQL then rejects grouped queries under ONLY_FULL_GROUP_BY.
  if (user.locationIds.length === 0) return { sql: `${column} = -1`, params: [] };
  return { sql: `${column} IN (${user.locationIds.map(() => '?').join(',')})`, params: user.locationIds };
}
