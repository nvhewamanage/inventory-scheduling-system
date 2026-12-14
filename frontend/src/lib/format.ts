export const fmtNum = (v: unknown, digits = 3) =>
  v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: digits });

export const fmtMoney = (v: unknown, compact = false) => {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (compact && Math.abs(n) >= 1000) {
    return 'LKR ' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }
  return 'LKR ' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const fmtSigned = (v: unknown, digits = 3) => {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  return (n > 0 ? '+' : '') + n.toLocaleString('en-US', { maximumFractionDigits: digits });
};

export const fmtDate = (v: unknown) =>
  v ? new Date(v as string).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (v: unknown) =>
  v ? new Date(v as string).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const fmtTime = (v: unknown) => (v ? new Date(v as string).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');

/** "in 3h", "12m ago" */
export function relTime(v: unknown) {
  if (!v) return '—';
  const diff = new Date(v as string).getTime() - Date.now();
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60000);
  const label = m < 1 ? 'now' : m < 60 ? `${m}m` : m < 60 * 48 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
  if (label === 'now') return 'just now';
  return diff > 0 ? `in ${label}` : `${label} ago`;
}

/** value for <input type="datetime-local"> */
export function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Rows uploaded without a material number carry a NO-CODE-… marker; show it in words, never as a number. */
export const matNo = (code: string | null | undefined) => (!code ? '' : code.startsWith('NO-CODE-') ? '(no material number)' : code);

export const initials = (name: string) =>
  name.split(/[\s._]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
