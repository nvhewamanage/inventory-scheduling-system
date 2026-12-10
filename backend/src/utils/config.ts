import { Db, pool, q } from '../db/pool';

export interface SystemConfig {
  max_count_attempts: number;
  counter_default_validity_hours: number;
  deadline_reminder_minutes: number;
  variance_tolerance_pct: number;
  close_requires_all_resolved: boolean;
  blind_count: boolean;
  organization_name: string;
  default_password: string;
}

export async function getConfig(db: Db = pool): Promise<SystemConfig> {
  const rows = await q<{ config_key: string; config_value: string; value_type: string }>(
    'SELECT config_key, config_value, value_type FROM system_config',
    [],
    db,
  );
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    out[r.config_key] =
      r.value_type === 'INT' || r.value_type === 'DECIMAL'
        ? Number(r.config_value)
        : r.value_type === 'BOOL'
          ? r.config_value === 'true'
          : r.config_value;
  }
  return out as unknown as SystemConfig;
}

/** True when counted is within the configured tolerance of book. */
export function isMatch(book: number, counted: number, tolerancePct: number) {
  if (book === counted) return true;
  if (!tolerancePct) return false;
  const base = Math.abs(book) || 1;
  return (Math.abs(counted - book) / base) * 100 <= tolerancePct;
}
