import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlertTriangle, ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, List, LogOut, MapPin, MessageSquareWarning, Minus, Plus, Search, Send, Square, Timer,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Logo, NotificationBell } from '../../components/Layout';
import { Button, ConfirmDialog, Empty, Loading, Notice, Progress, StatusPill, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, matNo, relTime } from '../../lib/format';
import './CounterApp.css';

/**
 * The Counter's app. Counters use it on a phone in the store, often with one hand, so the
 * buttons are big and the main one always sits in the bottom bar above the keyboard.
 */
export default function CounterApp() {
  return (
    <div className="cnt-app">
      <Routes>
        <Route index element={<Home />} />
        <Route path=":id" element={<CountScreen />} />
      </Routes>
    </div>
  );
}

function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function Header({ back, title, sub }: { back?: string; title?: string; sub?: string }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const now = useNow();
  const [leaving, setLeaving] = useState(false);
  const left = user?.validUntil ? new Date(user.validUntil).getTime() - now : null;
  return (
    <header className="cnt-header">
      <div className="cnt-header-row">
        {back ? <Link to={back} className="icon-btn cnt-touch" aria-label="Back"><ArrowLeft className="size-5" /></Link> : <Logo />}
        <div className="cnt-header-text">
          <div className="cnt-header-title">{title ?? 'My counting'}</div>
          <div className="cnt-header-sub">{sub ?? `${user?.username} · ${user?.fullName}`}</div>
        </div>
        <NotificationBell />
        <button onClick={() => setLeaving(true)} className="icon-btn cnt-touch" aria-label="Sign out"><LogOut className="size-4" /></button>
      </div>
      {left !== null && left < 2 * 3600_000 && (
        <div className="cnt-expiry">Your login expires {relTime(user!.validUntil)} — submit your counts before then.</div>
      )}
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} onConfirm={() => { logout(); nav('/login'); }}
        title="Sign out?" confirmLabel="Sign out" description="Your saved counts are kept. Sign in again to continue." />
    </header>
  );
}

// ------------------------------------------------------------------ Home
function Home() {
  const { user } = useAuth();
  const now = useNow();
  const { data, isLoading } = useQuery({ queryKey: ['counter', 'assignments'], queryFn: () => api.get<any[]>('/counter/assignments'), refetchInterval: 30_000 });
  const live = data?.filter((a) => ['ACTIVE', 'OVERDUE'].includes(a.status)) ?? [];
  const scheduled = data?.filter((a) => a.status === 'SCHEDULED') ?? [];
  const done = data?.filter((a) => a.status === 'SUBMITTED') ?? [];
  return (
    <>
      <Header />
      <main className="cnt-main">
        <div className="tile cnt-hello">
          <div className="cnt-hello-glow" />
          <div className="cnt-hello-name">Hello, {user!.fullName.split(' ')[0]}</div>
          <div className="cnt-hello-title">{live.length ? `${live.length} list${live.length > 1 ? 's' : ''} to count` : 'Nothing to count right now'}</div>
          <div className="cnt-hello-valid"><Timer className="size-4" /> Login valid until {fmtDateTime(user!.validUntil)}</div>
        </div>
        {isLoading ? <Loading /> : !data?.length ? (
          <div className="tile overflow-hidden"><Empty title="No counting yet">Finance will give you materials to count. They appear here and in your notifications.</Empty></div>
        ) : (
          <>
            {live.length > 0 && <Section title="Count now">{live.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
            {scheduled.length > 0 && <Section title="Coming up">{scheduled.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
            {done.length > 0 && <Section title="Submitted">{done.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
          </>
        )}
        <p className="cnt-footnote">You count physical stock only. Book balances are hidden so counts stay independent.</p>
      </main>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2 className="cnt-section-title">{title}</h2><div className="cnt-section-list">{children}</div></section>;
}

function AssignmentCard({ a, now }: { a: any; now: number }) {
  const locked = a.status === 'SCHEDULED';
  const submitted = a.status === 'SUBMITTED';
  const msLeft = new Date(a.deadlineAt).getTime() - now;
  const counted = submitted ? a.items : a.counted;
  const body = (
    <div className={clsx('tile cnt-card', !locked && !submitted && 'is-tappable')}>
      <div className="cnt-card-head">
        <div className="min-w-0">
          <div className="cnt-card-code"><span className="mono">{a.code}</span>{a.type === 'RECOUNT' && <StatusPill status="RECOUNT" />}</div>
          <div className="cnt-card-title">{a.title || a.sessionName}</div>
          <div className="cnt-card-where"><MapPin className="size-3.5" />{a.locationCode} · {a.stores}</div>
        </div>
        <StatusPill status={a.status} />
      </div>
      {locked ? (
        <div className="cnt-card-locked">Opens {fmtDateTime(a.startAt)} ({relTime(a.startAt)}) · {a.items} materials · due {fmtDateTime(a.deadlineAt)}</div>
      ) : (
        <div className="cnt-card-progress">
          <Progress value={counted} max={a.items} tone={submitted ? 'good' : 'brand'} />
          <div className="cnt-card-meta">
            <span className="tabular-nums">{counted} of {a.items} counted</span>
            {submitted ? <span>Submitted {fmtDateTime(a.submittedAt)}</span>
              : <span className={clsx(msLeft < 3600_000 && 'is-urgent')}><Clock className="cnt-inline-icon" />due {relTime(a.deadlineAt)}</span>}
          </div>
          {!submitted && <span className="cnt-card-go">{counted ? 'Continue counting' : 'Start counting'}<ChevronRight className="size-4" /></span>}
        </div>
      )}
    </div>
  );
  return locked || submitted ? body : <Link to={`/count/${a.id}`} className="block">{body}</Link>;
}

// ------------------------------------------------------------------ Counting
type Val = { qty: string; note: string; saved: boolean };

/** Keep only a number: digits and one decimal point (a comma counts as a point). */
const cleanQty = (s: string) => {
  const t = s.replace(',', '.').replace(/[^0-9.]/g, '');
  const i = t.indexOf('.');
  return i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '');
};
const isCounted = (v?: Val) => !!v && v.qty !== '';

function CountScreen() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const now = useNow(15_000);
  const { data: a, isLoading, error } = useQuery({ queryKey: ['counter', 'assignment', id], queryFn: () => api.get<any>(`/counter/assignments/${id}`) });
  const items: any[] = a?.items ?? [];
  const [vals, setVals] = useState<Record<number, Val>>({});
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<'focus' | 'list'>('focus');
  const [showNote, setShowNote] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [find, setFind] = useState('');
  // ids shown by the "Not counted" filter, fixed when it is turned on (rows stay while being typed into)
  const [openIds, setOpenIds] = useState<Set<number> | null>(null);
  const onlyOpen = openIds !== null;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!a) return;
    setVals(Object.fromEntries(a.items.map((i: any) => [i.id, { qty: i.qty === null ? '' : String(Number(i.qty)), note: i.note ?? '', saved: true }])));
    const firstOpen = a.items.findIndex((i: any) => i.qty === null);
    setIdx(firstOpen >= 0 ? firstOpen : 0);
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: ({ itemId, qty, note }: { itemId: number; qty: number | null; note: string }) => api.put(`/counter/assignments/${id}/items/${itemId}`, { qty, note: note || null }),
    onSuccess: (_r, v) => setVals((s) => ({ ...s, [v.itemId]: { ...s[v.itemId], saved: true } })),
    onError: (e) => toast.err(e, 'Not saved'),
  });
  const submit = useMutation({
    mutationFn: () => api.post(`/counter/assignments/${id}/submit`),
    onSuccess: () => { toast.ok('Counts submitted', 'Thank you. Finance will review your results.'); qc.invalidateQueries({ queryKey: ['counter'] }); nav('/count'); },
    onError: (e) => { toast.err(e, 'Could not submit'); setConfirm(false); },
  });

  const persist = (itemId: number) => {
    const v = vals[itemId];
    if (!v || v.saved) return;
    save.mutate({ itemId, qty: v.qty === '' || v.qty === '.' ? null : Number(v.qty), note: v.note });
  };
  const setVal = (itemId: number, patch: Partial<Omit<Val, 'saved'>>) => setVals((s) => ({ ...s, [itemId]: { ...s[itemId], ...patch, saved: false } }));
  const step = (itemId: number, by: number) => {
    const cur = Number(vals[itemId]?.qty || 0);
    setVal(itemId, { qty: String(Math.max(0, Math.round((cur + by) * 1000) / 1000)) });
  };

  const countedN = useMemo(() => items.filter((i) => isCounted(vals[i.id])).length, [items, vals]);
  const go = (n: number) => {
    if (items[idx]) persist(items[idx].id);
    setIdx(Math.max(0, Math.min(items.length - 1, n)));
    setShowNote(false);
    setTimeout(() => inputRef.current?.focus(), 30);
  };
  const nextOpen = () => {
    const after = items.findIndex((it, i) => i > idx && !isCounted(vals[it.id]));
    const any = items.findIndex((it) => !isCounted(vals[it.id]));
    go(after >= 0 ? after : any >= 0 ? any : Math.min(idx + 1, items.length - 1));
  };
  const switchMode = (m: 'focus' | 'list') => { if (items[idx]) persist(items[idx].id); setMode(m); };

  if (isLoading) return <><Header back="/count" /><Loading /></>;
  if (error || !a) return <><Header back="/count" /><div className="p-4"><Notice tone="warning">{(error as Error)?.message ?? 'Assignment not found'}</Notice></div></>;
  const expired = new Date(a.deadlineAt).getTime() <= now || a.status === 'OVERDUE';
  const readOnly = a.status !== 'ACTIVE' || expired;
  const it = items[idx];
  const v = it ? vals[it.id] : undefined;
  const left = items.length - countedN;
  const allDone = left === 0;
  const urgent = new Date(a.deadlineAt).getTime() - now < 3600_000;
  const isLast = idx === items.length - 1;

  const q = find.trim().toLowerCase();
  const shown = items
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => (!openIds || openIds.has(x.id)) && (!q || `${x.rackBin} ${x.description} ${matNo(x.matCode)}`.toLowerCase().includes(q)));

  return (
    <>
      <Header back="/count" title={a.title || a.code} sub={`${a.code}${a.type === 'RECOUNT' ? ' · Recount' : ''} · ${a.locationCode} · ${a.sessionCode}`} />
      <main className={clsx('cnt-main is-counting', readOnly && 'is-readonly')}>
        {readOnly && <Notice tone="warning">{a.status === 'SUBMITTED' ? 'Already submitted.' : 'The deadline has passed. Ask Finance to extend it — your saved counts are kept.'}</Notice>}

        <div className="cnt-status">
          <div className="cnt-status-row">
            <span className="cnt-status-count"><b>{countedN}</b> of {items.length} counted</span>
            <span className={clsx('cnt-due', urgent && 'is-urgent')}><Clock className="size-3.5" />Due {relTime(a.deadlineAt)}</span>
          </div>
          <Progress value={countedN} max={items.length} />
          <div className="cnt-modes" role="tablist" aria-label="How to count">
            <button role="tab" aria-selected={mode === 'focus'} onClick={() => switchMode('focus')} className={clsx('cnt-mode', mode === 'focus' && 'is-on')}><Square className="size-4" />One by one</button>
            <button role="tab" aria-selected={mode === 'list'} onClick={() => switchMode('list')} className={clsx('cnt-mode', mode === 'list' && 'is-on')}><List className="size-4" />Whole list</button>
          </div>
        </div>

        {mode === 'focus' && it && v && (
          <div className="tile cnt-item animate-in" key={it.id}>
            <div className="cnt-item-where">
              <div className="cnt-item-position">
                <span>Material {idx + 1} of {items.length}</span>
                {it.attempt > 1 && <StatusPill status="RECOUNT" label={`Count ${it.attempt}`} />}
              </div>
              <div className="cnt-item-bin"><MapPin className="cnt-item-bin-icon" /><span className="cnt-item-bin-code">{it.rackBin || '—'}</span></div>
              <div className="cnt-item-store">Rack & Bin · Store {it.sloc}</div>
            </div>
            <div className="cnt-item-body">
              <div className="cnt-item-name">{it.description}</div>
              <div className="cnt-item-code"><span className="mono">{matNo(it.matCode)}</span> · Unit <b>{it.unit}</b></div>

              <label className="cnt-qty-label" htmlFor="cnt-qty">How many {it.unit} did you count?</label>
              <div className="cnt-qty">
                <button type="button" className="cnt-step" disabled={readOnly || !Number(v.qty)} onClick={() => step(it.id, -1)} aria-label="One less"><Minus className="size-6" /></button>
                <input
                  id="cnt-qty"
                  ref={inputRef}
                  type="text"
                  inputMode="decimal"
                  enterKeyHint={isLast ? 'done' : 'next'}
                  autoComplete="off"
                  disabled={readOnly}
                  autoFocus
                  value={v.qty}
                  onChange={(e) => setVal(it.id, { qty: cleanQty(e.target.value) })}
                  onBlur={() => persist(it.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && v.qty !== '') { e.preventDefault(); nextOpen(); } }}
                  className="cnt-qty-input"
                  placeholder="0"
                />
                <button type="button" className="cnt-step" disabled={readOnly} onClick={() => step(it.id, 1)} aria-label="One more"><Plus className="size-6" /></button>
              </div>

              {(showNote || v.note) ? (
                <label className="cnt-note">
                  <span className="label">Problem with this material</span>
                  <textarea rows={2} className="input cnt-note-input" disabled={readOnly} value={v.note} onChange={(e) => setVal(it.id, { note: e.target.value })} onBlur={() => persist(it.id)}
                    placeholder="e.g. Damaged items, found in another bin, label missing" />
                </label>
              ) : !readOnly && (
                <button onClick={() => setShowNote(true)} className="cnt-note-link"><MessageSquareWarning className="size-4" /> Report a problem with this material</button>
              )}
            </div>
          </div>
        )}

        {mode === 'list' && (
          <>
            <div className="cnt-list-tools">
              <label className="cnt-search">
                <Search className="cnt-search-icon" />
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find Rack & Bin or material" className="cnt-search-input" />
              </label>
              <div className="cnt-chips">
                <button onClick={() => setOpenIds(null)} className={clsx('cnt-chip', !onlyOpen && 'is-on')}>All {items.length}</button>
                <button onClick={() => setOpenIds(new Set(items.filter((x) => !isCounted(vals[x.id])).map((x) => x.id)))} className={clsx('cnt-chip', onlyOpen && 'is-on')}>Not counted {left}</button>
              </div>
            </div>
            <div className="tile cnt-list">
              {shown.map(({ x, i }) => {
                const xv = vals[x.id];
                return (
                  <div key={x.id} className={clsx('cnt-row', i === idx && 'is-current')}>
                    <button onClick={() => { setIdx(i); setMode('focus'); }} className="cnt-row-text">
                      <div className="cnt-row-bin">{x.rackBin || '—'}</div>
                      <div className="cnt-row-name">{x.description}</div>
                      {xv?.note && <div className="cnt-row-note"><AlertTriangle className="cnt-inline-icon" />{xv.note}</div>}
                    </button>
                    <div className="cnt-row-qty">
                      <input
                        type="text" inputMode="decimal" enterKeyHint="next" autoComplete="off" disabled={readOnly} aria-label={`Quantity for ${x.rackBin}`}
                        value={xv?.qty ?? ''} onChange={(e) => setVal(x.id, { qty: cleanQty(e.target.value) })} onBlur={() => persist(x.id)}
                        className={clsx('cnt-row-input', !isCounted(xv) && 'is-empty')}
                      />
                      <span className="cnt-row-unit">{x.unit}</span>
                    </div>
                    <span className="cnt-row-state">{isCounted(xv) && (xv!.saved ? <Check className="size-4 text-emerald-600" /> : <span className="cnt-saving" title="Saving…" />)}</span>
                  </div>
                );
              })}
              {!shown.length && <p className="cnt-list-empty">{onlyOpen && !q ? 'Everything is counted.' : 'No material matches.'}</p>}
              {onlyOpen && shown.length > 0 && left < (openIds?.size ?? 0) && (
                <button className="cnt-list-refresh" onClick={() => setOpenIds(new Set(items.filter((x) => !isCounted(vals[x.id])).map((x) => x.id)))}>Hide the ones you just counted</button>
              )}
            </div>
          </>
        )}
      </main>

      {!readOnly && (
        <div className="cnt-bar">
          <div className="cnt-bar-inner">
            <div className="cnt-bar-note">{allDone ? 'All materials counted — check, then submit' : `${left} left to count · saved automatically`}</div>
            {mode === 'focus' && it && v ? (
              <div className={clsx('cnt-bar-actions', allDone && 'is-done')}>
                <Button variant="secondary" size="lg" className="cnt-bar-icon" onClick={() => go(idx - 1)} disabled={idx === 0} icon={<ChevronLeft className="size-5" />} aria-label="Previous material" />
                {allDone ? (
                  <>
                    <Button variant="secondary" size="lg" className="cnt-bar-icon" onClick={() => go(idx + 1)} disabled={isLast} icon={<ChevronRight className="size-5" />} aria-label="Next material" />
                    <Button size="lg" variant="success" className="cnt-bar-main" icon={<Send className="size-4" />} onClick={() => { persist(it.id); setConfirm(true); }}>Submit counts</Button>
                  </>
                ) : (
                  <Button size="lg" className="cnt-bar-main" onClick={nextOpen} disabled={v.qty === ''}>
                    {v.qty === '' ? 'Enter the quantity' : <>Save & next <ChevronRight className="size-5" /></>}
                  </Button>
                )}
              </div>
            ) : (
              <div className="cnt-bar-actions">
                <Button size="lg" variant="success" className="cnt-bar-main" icon={<Send className="size-4" />} disabled={!allDone} onClick={() => { if (it) persist(it.id); setConfirm(true); }}>
                  {allDone ? 'Submit counts' : `${left} still to count`}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => submit.mutate()} loading={submit.isPending || save.isPending}
        title="Submit all counts?" confirmLabel="Submit counts"
        description={`You are submitting ${items.length} counts for ${a.code}. After submitting you can no longer change them. Finance will review the results.`} />
    </>
  );
}
