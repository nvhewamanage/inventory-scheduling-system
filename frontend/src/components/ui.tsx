import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, KeyRound, Loader2, Search, X, XCircle } from 'lucide-react';
import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import './ui.css';

// ------------------------------------------------------------------ Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'accent';
export function Button({
  variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx('btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, className)}
    >
      {loading ? <Loader2 className="btn-spinner" /> : icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Form controls
export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('field', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx('input', className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={clsx('input', className)} />;
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={clsx('input', className)}>{children}</select>
);

export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const t = setTimeout(() => v !== value && onChange(v), 300);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={clsx('search-box', className)}>
      <Search className="search-box-icon" />
      <input className="input" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
    </div>
  );
}

/** A row of filter buttons on a grey strip; the chosen one is white. */
export function Segmented<T extends string>({ options, value, onChange, className }: { options: { key: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx('segmented', className)}>
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={clsx('segmented-option', value === o.key && 'is-active')}
        >
          {o.label}
          {o.count !== undefined && <span className="segmented-count">{o.count}</span>}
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
        <div className="card-head">
          <div className="card-heading">
            {title && <h3 className="card-title">{icon && <span className="card-title-icon">{icon}</span>}{title}</h3>}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      <div className={clsx(padded ? 'card-body' : 'card-inset', !title && !actions && 'no-head', bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, description, actions, back }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="page-header">
      <div className="page-header-text">
        {back && (
          <Link to={back} className="page-back">
            <ChevronLeft className="size-4" /> Back
          </Link>
        )}
        {eyebrow && <div className="page-eyebrow">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{children}</h2>
      {actions}
    </div>
  );
}

// ------------------------------------------------------------------ Stat tile
export function Stat({ label, value, unit, sub, tone = 'default', icon, to, chip, visual }: {
  label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: 'default' | 'good' | 'warning' | 'critical' | 'brand'; icon?: ReactNode; to?: string; chip?: ReactNode; visual?: ReactNode;
}) {
  const chipTone = tone === 'default' ? 'neutral' : tone;
  const body = (
    <div className={clsx('tile stat', to && 'is-link')}>
      <div className="stat-head">
        {icon && <span className="stat-icon">{icon}</span>}
        <span className="stat-label">{label}</span>
        {chip !== undefined && chip !== null && <span className={clsx('stat-chip', `tone-${chipTone}`)}>{chip}</span>}
      </div>
      <div className="stat-row">
        <div className="stat-value">
          {value}{unit && <span className="stat-unit">{unit}</span>}
        </div>
        {visual}
      </div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

// ------------------------------------------------------------------ Status pill (always labelled)
type Tone = 'neutral' | 'info' | 'good' | 'warning' | 'serious' | 'critical' | 'violet';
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

/** The same plain label a StatusPill shows, for selects and text. */
export const statusLabel = (status: string) => STATUS[status]?.[1] ?? status.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function StatusPill({ status, label, tone }: { status?: string; label?: string; tone?: Tone }) {
  const [t, l] = status ? STATUS[status] ?? ['neutral', status] : [tone ?? 'neutral', label ?? ''];
  return (
    <span className={clsx('pill', `tone-${tone ?? t}`)}>
      {label ?? l}
    </span>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={clsx('badge', `tone-${tone}`, className)}>{children}</span>;
}

export const Dot = ({ color }: { color: string }) => <span className="dot" style={{ background: color }} />;

// ------------------------------------------------------------------ Progress
export function Progress({ value, max = 100, tone = 'brand', className }: { value: number; max?: number; tone?: 'brand' | 'good' | 'ink'; className?: string }) {
  const p = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={clsx('progress', className)} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('progress-fill', tone !== 'brand' && tone)} style={{ width: `${p}%` }} />
    </div>
  );
}

// ------------------------------------------------------------------ States
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('spinner', className)} />;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading">
      <Spinner /> {label}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="error-box">
      <XCircle className="error-box-icon" /> <span>{(error as Error).message ?? String(error)}</span>
    </div>
  );
}

export function Notice({ tone = 'info', children, icon }: { tone?: 'info' | 'warning' | 'good'; children: ReactNode; icon?: ReactNode }) {
  return (
    <div className={clsx('notice', tone !== 'info' && tone)}>
      <span className="notice-icon">{icon ?? (tone === 'warning' ? <AlertTriangle className="size-4" /> : <Info className="size-4" />)}</span>
      <div>{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Pages pass a new onClose on every render; keep the latest one without re-running the effects below.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  // Put the cursor in the first box once, when the window opens, not again while typing.
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>('input,select,textarea')?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={clsx('modal animate-in', size !== 'md' && `modal-${size}`)}
      >
        <div className="modal-head">
          <div>
            <h2 className="modal-title">{title}</h2>
            {description && <p className="modal-description">{description}</p>}
          </div>
          <button onClick={onClose} className="icon-btn modal-close" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="modal-body scroll-thin">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: ReactNode; count?: number }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="tabs scroll-thin">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={clsx('tab', value === t.key && 'is-active')}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Pagination
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span className="tabular-nums">
        {total === 0 ? 'No results' : `${((page - 1) * pageSize + 1).toLocaleString()}–${Math.min(total, page * pageSize).toLocaleString()} of ${total.toLocaleString()}`}
      </span>
      <div className="pager-controls">
        <button className="icon-btn pager-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></button>
        <span className="tabular-nums">{page} / {pages}</span>
        <button className="icon-btn pager-btn" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></button>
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
      <div className="toasts">
        {items.map((t) => (
          <div key={t.id} className="toast animate-in">
            {t.tone === 'good' ? <CheckCircle2 className="toast-icon good" /> : t.tone === 'critical' ? <XCircle className="toast-icon critical" /> : <Info className="toast-icon" />}
            <div className="toast-text">
              <div className="toast-title">{t.title}</div>
              {t.body && <div className="toast-body">{t.body}</div>}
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
      {description && <p className="confirm-text">{description}</p>}
      {children}
      {requireReason && (
        <Field label={reasonLabel} className="mt-4">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

/** Shows a new password once, so it can be copied and handed over. */
export function SecretReveal({ username, password }: { username: string; password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret">
      <div className="secret-note">Hand these sign-in details to the person directly.</div>
      <div className="secret-grid">
        <span className="secret-key">Username</span><span className="mono font-semibold">{username}</span>
        <span className="secret-key">Password</span><span className="mono secret-password font-semibold">{password}</span>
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
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" className={clsx('drawer animate-in', width)}>
        <div className="drawer-head">
          <div className="drawer-heading">
            <h2 className="drawer-title">{title}</h2>
            {subtitle && <div className="drawer-subtitle">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="icon-btn modal-close" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="drawer-body scroll-thin">{children}</div>
        {footer && <div className="drawer-footer">{footer}</div>}
      </aside>
    </div>
  );
}

/** Label and value pairs, used in the side panels. */
export function DetailList({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="detail-list">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents"><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------ Default password (new accounts and resets)
/** Every new account (and every reset) starts with the shared default password from Settings. */
export function useDefaultPassword() {
  return useQuery({ queryKey: ['default-password'], queryFn: () => api.get<{ password: string }>('/default-password'), staleTime: 60_000 }).data?.password;
}

export function DefaultPasswordNote({ note }: { note: ReactNode }) {
  const password = useDefaultPassword();
  return (
    <div>
      <span className="label">Password</span>
      <div className="default-pw">
        <div className="min-w-0">
          <div className="default-pw-caption">Default password</div>
          <div className="mono default-pw-value">{password ?? '…'}</div>
        </div>
        <KeyRound className="default-pw-icon" />
      </div>
      <p className="default-pw-note">{note}</p>
    </div>
  );
}
