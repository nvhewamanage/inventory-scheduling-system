import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Eye, EyeOff, Info, Loader2, Search, X, XCircle } from 'lucide-react';
import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';

// ------------------------------------------------------------------ Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'accent';
const variants: Record<Variant, string> = {
  primary: 'bg-ink-900 text-white hover:bg-ink-800 shadow-sm',
  accent: 'bg-brand-500 text-white hover:bg-brand-600 shadow-sm',
  secondary: 'bg-white text-zinc-700 border border-line hover:bg-zinc-50 shadow-[0_1px_1px_rgba(0,0,0,0.04)]',
  ghost: 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
};

export function Button({
  variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition active:translate-y-px disabled:pointer-events-none disabled:opacity-45',
        size === 'sm' && 'h-8 px-2.5 text-[13px]',
        size === 'md' && 'h-9 px-3.5 text-sm',
        size === 'lg' && 'h-11 px-5 text-[15px]',
        variants[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Form controls
export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-zinc-500">{hint}</span> : null}
    </label>
  );
}

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx('input', className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={clsx('input', className)} />;
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={clsx('input pr-8', className)}>{children}</select>
);

export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const t = setTimeout(() => v !== value && onChange(v), 300);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={clsx('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
      <input className="input pl-9" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
    </div>
  );
}

/** Pill-style segmented filter (grey track, white active segment). */
export function Segmented<T extends string>({ options, value, onChange, className }: { options: { key: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx('inline-flex flex-wrap gap-0.5 rounded-xl bg-zinc-100 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={clsx(
            'rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition',
            value === o.key ? 'bg-white text-zinc-900 shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-zinc-500 hover:text-zinc-800',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className={clsx('ml-1.5 tabular-nums', value === o.key ? 'text-zinc-500' : 'text-zinc-400')}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Card / Page
export function Card({ title, subtitle, actions, children, className, bodyClass, padded = true, icon }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; bodyClass?: string; padded?: boolean; icon?: ReactNode;
}) {
  return (
    <section className={clsx('card animate-in overflow-hidden', className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            {title && <h3 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900">{icon && <span className="text-zinc-700">{icon}</span>}{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[13px] text-zinc-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={clsx(padded ? 'px-5 pb-5' : 'mx-3 mb-3 overflow-hidden rounded-xl border border-line bg-white', !title && !actions && (padded ? 'pt-5' : 'mt-3'), bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, description, actions, back }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="mb-2 inline-flex items-center gap-1 text-[13px] font-medium text-zinc-500 hover:text-zinc-800">
            <ChevronLeft className="size-4" /> Back
          </Link>
        )}
        {eyebrow && <div className="mb-1 text-[12.5px] font-medium text-zinc-500">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-zinc-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold tracking-tight text-zinc-900">{children}</h2>
      {actions}
    </div>
  );
}

// ------------------------------------------------------------------ Stat tile
export function Stat({ label, value, unit, sub, tone = 'default', icon, to, chip, visual }: {
  label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: 'default' | 'good' | 'warning' | 'critical' | 'brand'; icon?: ReactNode; to?: string; chip?: ReactNode; visual?: ReactNode;
}) {
  const chipCls = { default: 'bg-zinc-100 text-zinc-600', good: 'bg-emerald-50 text-emerald-700', warning: 'bg-amber-50 text-amber-700', critical: 'bg-red-50 text-red-700', brand: 'bg-brand-50 text-brand-700' }[tone];
  const body = (
    <div className={clsx('tile flex h-full flex-col gap-2.5 p-4 transition', to && 'hover:border-zinc-300 hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)]')}>
      <div className="flex items-center gap-2">
        {icon && <span className="text-zinc-700 [&>svg]:size-4">{icon}</span>}
        <span className="truncate text-[13.5px] font-medium text-zinc-700">{label}</span>
        {chip !== undefined && chip !== null && <span className={clsx('rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', chipCls)}>{chip}</span>}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="text-[30px] leading-none font-semibold tracking-tight text-zinc-900 tabular-nums">
          {value}{unit && <span className="ml-1 text-sm font-medium text-zinc-500">{unit}</span>}
        </div>
        {visual}
      </div>
      {sub && <div className="text-[12.5px] text-zinc-500">{sub}</div>}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

// ------------------------------------------------------------------ Status pill (always labelled)
type Tone = 'neutral' | 'info' | 'good' | 'warning' | 'serious' | 'critical' | 'violet';
const toneCls: Record<Tone, string> = {
  neutral: 'bg-zinc-100 text-zinc-600',
  info: 'bg-blue-50 text-blue-700',
  good: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  serious: 'bg-orange-50 text-orange-700',
  critical: 'bg-red-50 text-red-700',
  violet: 'bg-violet-50 text-violet-700',
};
const STATUS: Record<string, [Tone, string]> = {
  ACTIVE: ['info', 'Active'], DRAFT: ['neutral', 'Draft'], REVIEW: ['violet', 'In review'], CLOSED: ['good', 'Closed'], CANCELLED: ['neutral', 'Cancelled'],
  SCHEDULED: ['violet', 'Scheduled'], OVERDUE: ['critical', 'Overdue'], SUBMITTED: ['good', 'Submitted'],
  UNASSIGNED: ['neutral', 'Unassigned'], ASSIGNED: ['info', 'Assigned'], COUNTED: ['violet', 'To verify'],
  DISCREPANCY: ['critical', 'Discrepancy'], RECOUNT: ['warning', 'Recount'], PENDING_APPROVAL: ['serious', 'Pending approval'],
  VERIFIED: ['good', 'Verified'], ADJUSTED: ['good', 'Adjusted'],
  OPEN: ['critical', 'Open'], RESOLVED: ['good', 'Resolved'], PENDING: ['warning', 'Pending'], APPROVED: ['good', 'Approved'], REJECTED: ['critical', 'Rejected'],
  COMPLETED: ['good', 'Completed'], EXPIRED: ['neutral', 'Expired'], DISABLED: ['neutral', 'Disabled'], REVOKED: ['neutral', 'Revoked'],
  SUPERSEDED: ['neutral', 'Superseded'], INACTIVE: ['neutral', 'Inactive'], ONBOARDING: ['violet', 'Onboarding'],
  FIRST: ['info', '1st count'],
};

export function StatusPill({ status, label, tone }: { status?: string; label?: string; tone?: Tone }) {
  const [t, l] = status ? STATUS[status] ?? ['neutral', status] : [tone ?? 'neutral', label ?? ''];
  return (
    <span className={clsx('inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-medium whitespace-nowrap', toneCls[tone ?? t])}>
      {label ?? l}
    </span>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={clsx('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11.5px] font-medium', toneCls[tone], className)}>{children}</span>;
}

export const Dot = ({ color }: { color: string }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />;

// ------------------------------------------------------------------ Progress
export function Progress({ value, max = 100, tone = 'brand', className }: { value: number; max?: number; tone?: 'brand' | 'good' | 'ink'; className?: string }) {
  const p = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={clsx('h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/70', className)} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('h-full rounded-full transition-all', tone === 'good' ? 'bg-emerald-500' : tone === 'ink' ? 'bg-ink-800' : 'bg-brand-500')} style={{ width: `${p}%` }} />
    </div>
  );
}

// ------------------------------------------------------------------ States
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('size-5 animate-spin text-zinc-400', className)} />;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
      <Spinner /> {label}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center bg-white px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-11 place-items-center rounded-xl border border-line bg-zinc-50 text-zinc-500">{icon}</div>}
      <div className="text-sm font-semibold text-zinc-800">{title}</div>
      {children && <div className="mt-1 max-w-sm text-[13px] text-zinc-500">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
      <XCircle className="mt-0.5 size-4 shrink-0" /> <span>{(error as Error).message ?? String(error)}</span>
    </div>
  );
}

export function Notice({ tone = 'info', children, icon }: { tone?: 'info' | 'warning' | 'good'; children: ReactNode; icon?: ReactNode }) {
  const cls = { info: 'border-line bg-white text-zinc-700', warning: 'border-amber-200 bg-amber-50 text-amber-900', good: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tone];
  return (
    <div className={clsx('flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]', cls)}>
      <span className={clsx('mt-0.5 shrink-0', tone === 'info' && 'text-zinc-400')}>{icon ?? (tone === 'warning' ? <AlertTriangle className="size-4" /> : <Info className="size-4" />)}</span>
      <div>{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,select,textarea')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-zinc-950/30 p-4 pt-[8vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={clsx('animate-in w-full rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-900/5', { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-5xl' }[size])}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-zinc-500">{description}</p>}
          </div>
          <button onClick={onClose} className="icon-btn size-8" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-3 scroll-thin">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-6 pt-3 pb-5">{footer}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: ReactNode; count?: number }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line scroll-thin">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={clsx(
            '-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition',
            value === t.key ? 'border-ink-900 text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800',
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className={clsx('rounded-md px-1.5 text-[11px] font-semibold tabular-nums', value === t.key ? 'bg-brand-50 text-brand-700' : 'bg-zinc-100 text-zinc-500')}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Pagination
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13px] text-zinc-500">
      <span className="tabular-nums">
        {total === 0 ? 'No results' : `${((page - 1) * pageSize + 1).toLocaleString()}–${Math.min(total, page * pageSize).toLocaleString()} of ${total.toLocaleString()}`}
      </span>
      <div className="flex items-center gap-2">
        <button className="icon-btn size-8 disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></button>
        <span className="tabular-nums">{page} / {pages}</span>
        <button className="icon-btn size-8 disabled:opacity-40" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Toasts
interface Toast { id: number; tone: 'good' | 'critical' | 'info'; title: string; body?: string }
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.tone === 'critical' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className="animate-in pointer-events-auto flex gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm shadow-xl">
            {t.tone === 'good' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : t.tone === 'critical' ? <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" /> : <Info className="mt-0.5 size-4 shrink-0 text-brand-600" />}
            <div className="min-w-0">
              <div className="font-medium text-zinc-900">{t.title}</div>
              {t.body && <div className="mt-0.5 text-[13px] break-words text-zinc-500">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastCtx);
  return {
    ok: (title: string, body?: string) => push({ tone: 'good', title, body }),
    err: (e: unknown, title = 'Something went wrong') => push({ tone: 'critical', title, body: (e as Error)?.message ?? String(e) }),
    info: (title: string, body?: string) => push({ tone: 'info', title, body }),
  };
}

// ------------------------------------------------------------------ Confirm with reason
export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = 'Confirm', danger, requireReason, reasonLabel = 'Reason', loading, children }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void; title: string; description?: ReactNode; confirmLabel?: string;
  danger?: boolean; requireReason?: boolean; reasonLabel?: string; loading?: boolean; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) setReason(''); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} disabled={requireReason && reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button>
      </>}
    >
      {description && <p className="text-sm text-zinc-600">{description}</p>}
      {children}
      {requireReason && (
        <Field label={reasonLabel} className="mt-4">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

/** One-time secret display (temporary passwords). */
export function SecretReveal({ username, password }: { username: string; password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-zinc-50 p-4">
      <div className="text-[13px] text-zinc-600">Hand these credentials to the person directly. The password is shown <b className="text-zinc-900">only once</b>.</div>
      <div className="mt-3 grid grid-cols-[90px_1fr] gap-y-1.5 text-sm">
        <span className="text-zinc-500">Username</span><span className="mono font-semibold">{username}</span>
        <span className="text-zinc-500">Password</span><span className="mono text-lg font-semibold tracking-wider">{password}</span>
      </div>
      <Button size="sm" variant="secondary" className="mt-3" onClick={() => { navigator.clipboard?.writeText(`${username} / ${password}`); setCopied(true); }}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

// ------------------------------------------------------------------ Drawer (right-side detail panel)
export function Drawer({ open, onClose, title, subtitle, children, footer, width = 'max-w-xl' }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-zinc-950/25 backdrop-blur-[1px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" className={clsx('animate-in flex h-full w-full flex-col bg-white shadow-2xl', width)}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-zinc-900">{title}</h2>
            {subtitle && <div className="mt-0.5 text-[13px] text-zinc-500">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="icon-btn size-8" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 scroll-thin">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-3">{footer}</div>}
      </aside>
    </div>
  );
}

/** Label/value list used in detail drawers. */
export function DetailList({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-2.5 text-[13.5px]">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents"><dt className="text-zinc-500">{k}</dt><dd className="min-w-0 text-zinc-900">{v}</dd></div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------ Password choice (new accounts)
export interface PasswordValue { mode: 'generate' | 'set'; password: string; confirm: string }
export const emptyPassword = (): PasswordValue => ({ mode: 'generate', password: '', confirm: '' });

/** Rules mirror the server: 8+ characters, at least one letter and one number. */
export function passwordProblems(v: PasswordValue) {
  if (v.mode === 'generate') return [];
  const p: string[] = [];
  if (v.password.length < 8) p.push('length');
  if (!/[A-Za-z]/.test(v.password)) p.push('letter');
  if (!/[0-9]/.test(v.password)) p.push('number');
  if (v.password !== v.confirm) p.push('match');
  return p;
}

export function PasswordChoice({ value, onChange, children }: { value: PasswordValue; onChange: (v: PasswordValue) => void; children?: ReactNode }) {
  const [show, setShow] = useState(false);
  const set = (p: Partial<PasswordValue>) => onChange({ ...value, ...p });
  const problems = passwordProblems(value);
  const rules: [string, string][] = [['length', 'At least 8 characters'], ['letter', 'A letter'], ['number', 'A number']];
  return (
    <div>
      <span className="label">Password</span>
      <div className="grid gap-2 sm:grid-cols-2">
        {([['generate', 'Generate a secure password', 'Shown once after saving'], ['set', 'Set a password', 'Type the password yourself']] as const).map(([m, t, d]) => (
          <button key={m} type="button" onClick={() => set({ mode: m })}
            className={clsx('rounded-xl border bg-white px-3.5 py-2.5 text-left transition', value.mode === m ? 'border-ink-900 ring-1 ring-ink-900' : 'border-line hover:border-zinc-300')}>
            <span className="block text-[13.5px] font-medium">{t}</span>
            <span className="text-[12px] text-zinc-500">{d}</span>
          </button>
        ))}
      </div>
      {value.mode === 'set' && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">New password</span>
              <div className="relative">
                <input className="input pr-10" type={show ? 'text' : 'password'} autoComplete="new-password" value={value.password} onChange={(e) => set({ password: e.target.value })} />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-zinc-700" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>
            <label className="block">
              <span className="label">Confirm password</span>
              <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={value.confirm} onChange={(e) => set({ confirm: e.target.value })} />
              {value.confirm && problems.includes('match') && <span className="mt-1 block text-xs text-red-600">Passwords don't match</span>}
            </label>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
            {rules.map(([k, l]) => {
              const ok = !problems.includes(k);
              return (
                <span key={k} className={clsx('inline-flex items-center gap-1.5', ok ? 'text-emerald-700' : 'text-zinc-500')}>
                  {ok ? <CheckCircle2 className="size-3.5" /> : <span className="size-3.5 rounded-full border border-zinc-300" />}{l}
                </span>
              );
            })}
          </div>
          {children}
        </div>
      )}
    </div>
  );
}
