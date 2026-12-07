import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlertTriangle, ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, List, LogOut, MapPin, MessageSquareWarning, Send, Square, Timer,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Logo, NotificationBell } from '../../components/Layout';
import { Button, ConfirmDialog, Empty, Loading, Notice, Progress, StatusPill, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, relTime } from '../../lib/format';

export default function CounterApp() {
  return (
    <div className="min-h-screen bg-panel">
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
  const left = user?.validUntil ? new Date(user.validUntil).getTime() - now : null;
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
        {back ? <Link to={back} className="icon-btn" aria-label="Back"><ArrowLeft className="size-5" /></Link> : <Logo />}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[15px] font-semibold text-zinc-900">{title ?? 'My counting'}</div>
          <div className="truncate text-[11.5px] text-zinc-500">{sub ?? `${user?.username} · ${user?.fullName}`}</div>
        </div>
        <NotificationBell />
        <button onClick={() => { logout(); nav('/login'); }} className="icon-btn" aria-label="Sign out"><LogOut className="size-4" /></button>
      </div>
      {left !== null && left < 2 * 3600_000 && (
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs font-medium text-amber-800">Your login expires {relTime(user!.validUntil)} — submit your counts before then.</div>
      )}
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
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-5">
        <div className="tile relative overflow-hidden p-5"><div className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-brand-100/70 blur-2xl" />
          <div className="relative text-sm text-zinc-500">Hello, {user!.fullName.split(' ')[0]}</div>
          <div className="relative mt-1 text-2xl font-semibold tracking-tight">{live.length ? `${live.length} assignment${live.length > 1 ? 's' : ''} to count` : 'No counting right now'}</div>
          <div className="relative mt-3 inline-flex items-center gap-2 rounded-lg bg-brand-50 px-2.5 py-1 text-[13px] font-medium text-brand-700"><Timer className="size-4" /> Login valid until {fmtDateTime(user!.validUntil)}</div>
        </div>
        {isLoading ? <Loading /> : !data?.length ? (
          <div className="tile overflow-hidden"><Empty title="No assignments yet">Finance will assign materials to you. New assignments appear here and in your notifications.</Empty></div>
        ) : (
          <>
            {live.length > 0 && <Section title="Count now">{live.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
            {scheduled.length > 0 && <Section title="Scheduled">{scheduled.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
            {done.length > 0 && <Section title="Submitted">{done.map((a) => <AssignmentCard key={a.id} a={a} now={now} />)}</Section>}
          </>
        )}
        <p className="pb-6 text-center text-xs text-zinc-400">You count physical stock only. Book balances are hidden so counts stay independent.</p>
      </main>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{title}</h2><div className="space-y-3">{children}</div></section>;
}

function AssignmentCard({ a, now }: { a: any; now: number }) {
  const locked = a.status === 'SCHEDULED';
  const msLeft = new Date(a.deadlineAt).getTime() - now;
  const body = (
    <div className={clsx('tile p-4 transition', !locked && a.status !== 'SUBMITTED' && 'active:scale-[0.99] hover:border-brand-300')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><span className="mono text-xs text-zinc-500">{a.code}</span>{a.type === 'RECOUNT' && <StatusPill status="RECOUNT" />}</div>
          <div className="mt-0.5 font-semibold">{a.title || a.sessionName}</div>
          <div className="mt-0.5 flex items-center gap-1 text-[13px] text-zinc-500"><MapPin className="size-3.5" />{a.locationCode} · {a.stores}</div>
        </div>
        <StatusPill status={a.status} />
      </div>
      {!locked && (
        <div className="mt-3">
          <Progress value={a.status === 'SUBMITTED' ? a.items : a.counted} max={a.items} tone={a.status === 'SUBMITTED' ? 'good' : 'brand'} />
          <div className="mt-1.5 flex justify-between text-xs text-zinc-500">
            <span className="tabular-nums">{a.status === 'SUBMITTED' ? a.items : a.counted} / {a.items} counted</span>
            {a.status === 'SUBMITTED' ? <span>Submitted {fmtDateTime(a.submittedAt)}</span>
              : <span className={clsx(msLeft < 3600_000 && 'font-semibold text-red-700')}><Clock className="mr-1 inline size-3" />due {relTime(a.deadlineAt)}</span>}
          </div>
        </div>
      )}
      {locked && <div className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-[13px] text-violet-800">Opens {fmtDateTime(a.startAt)} ({relTime(a.startAt)}) · {a.items} materials · due {fmtDateTime(a.deadlineAt)}</div>}
    </div>
  );
  return locked || a.status === 'SUBMITTED' ? body : <Link to={`/count/${a.id}`} className="block">{body}</Link>;
}

// ------------------------------------------------------------------ Counting
function CountScreen() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const now = useNow(15_000);
  const { data: a, isLoading, error } = useQuery({ queryKey: ['counter', 'assignment', id], queryFn: () => api.get<any>(`/counter/assignments/${id}`) });
  const items: any[] = a?.items ?? [];
  const [vals, setVals] = useState<Record<number, { qty: string; note: string; saved: boolean }>>({});
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<'focus' | 'list'>('focus');
  const [showNote, setShowNote] = useState(false);
  const [confirm, setConfirm] = useState(false);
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
    save.mutate({ itemId, qty: v.qty === '' ? null : Number(v.qty), note: v.note });
  };
  const setVal = (itemId: number, patch: Partial<{ qty: string; note: string }>) => setVals((s) => ({ ...s, [itemId]: { ...s[itemId], ...patch, saved: false } }));

  const countedN = useMemo(() => items.filter((i) => vals[i.id]?.qty !== '' && vals[i.id]?.qty !== undefined).length, [items, vals]);
  const go = (n: number) => {
    if (items[idx]) persist(items[idx].id);
    setIdx(Math.max(0, Math.min(items.length - 1, n)));
    setShowNote(false);
    setTimeout(() => inputRef.current?.focus(), 30);
  };
  const nextOpen = () => {
    const after = items.findIndex((it, i) => i > idx && (vals[it.id]?.qty ?? '') === '');
    const any = items.findIndex((it) => (vals[it.id]?.qty ?? '') === '');
    go(after >= 0 ? after : any >= 0 ? any : idx);
  };

  if (isLoading) return <><Header back="/count" /><Loading /></>;
  if (error || !a) return <><Header back="/count" /><div className="p-4"><Notice tone="warning">{(error as Error)?.message ?? 'Assignment not found'}</Notice></div></>;
  const expired = new Date(a.deadlineAt).getTime() <= now || a.status === 'OVERDUE';
  const readOnly = a.status !== 'ACTIVE' || expired;
  const it = items[idx];
  const v = it ? vals[it.id] : undefined;

  return (
    <>
      <Header back="/count" title={`${a.code}${a.type === 'RECOUNT' ? ' · Recount' : ''}`} sub={`${a.locationCode} · ${a.sessionCode} · due ${fmtDateTime(a.deadlineAt)}`} />
      <main className="mx-auto max-w-3xl px-4 pt-4 pb-28">
        {readOnly && <div className="mb-3"><Notice tone="warning">{a.status === 'SUBMITTED' ? 'Already submitted.' : 'The deadline has passed. Ask Finance to extend it — your saved counts are kept.'}</Notice></div>}
        <div className="mb-3 flex items-center gap-3">
          <div className="flex-1"><Progress value={countedN} max={items.length} /></div>
          <span className="text-[13px] font-medium tabular-nums">{countedN}/{items.length}</span>
          <div className="flex rounded-lg bg-white p-0.5 ring-1 ring-line">
            <button onClick={() => setMode('focus')} className={clsx('rounded-md p-1.5', mode === 'focus' ? 'bg-ink-900 text-white' : 'text-zinc-500')} aria-label="One at a time"><Square className="size-4" /></button>
            <button onClick={() => { if (it) persist(it.id); setMode('list'); }} className={clsx('rounded-md p-1.5', mode === 'list' ? 'bg-ink-900 text-white' : 'text-zinc-500')} aria-label="List view"><List className="size-4" /></button>
          </div>
        </div>

        {mode === 'focus' && it && v && (
          <div className="tile animate-in overflow-hidden" key={it.id}>
            <div className="border-b border-line bg-zinc-50 px-5 py-3">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Material {idx + 1} of {items.length}</span>
                {it.attempt > 1 && <StatusPill status="RECOUNT" label={`Attempt ${it.attempt}`} />}
              </div>
              <div className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight"><MapPin className="size-5 text-flame-600" /><span className="mono text-[22px]">{it.rackBin || '—'}</span></div>
              <div className="text-xs text-zinc-500">Rack & Bin · Store {it.sloc}</div>
            </div>
            <div className="px-5 py-4">
              <div className="text-lg leading-snug font-semibold">{it.description}</div>
              <div className="mt-1 text-[13px] text-zinc-500"><span className="mono">{it.matCode}</span> · Unit <b>{it.unit}</b></div>
              <label className="mt-5 block">
                <span className="label">Counted quantity ({it.unit})</span>
                <input
                  ref={inputRef}
                  inputMode="decimal"
                  type="number"
                  min={0}
                  step="any"
                  disabled={readOnly}
                  autoFocus
                  value={v.qty}
                  onChange={(e) => setVal(it.id, { qty: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && v.qty !== '' && nextOpen()}
                  className="h-20 w-full rounded-2xl border-2 border-brand-500 bg-white text-center text-5xl font-semibold tracking-tight tabular-nums outline-none placeholder:text-2xl placeholder:font-normal placeholder:text-zinc-300 focus:ring-4 focus:ring-brand-100 disabled:border-zinc-200 disabled:bg-zinc-50"
                  placeholder="Enter qty"
                />
              </label>
              {(showNote || v.note) ? (
                <label className="mt-3 block">
                  <span className="label">Note / issue</span>
                  <textarea rows={2} className="input" disabled={readOnly} value={v.note} onChange={(e) => setVal(it.id, { note: e.target.value })} placeholder="e.g. Damaged items, found in another bin, label missing" />
                </label>
              ) : !readOnly && (
                <button onClick={() => setShowNote(true)} className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-amber-700"><MessageSquareWarning className="size-4" /> Report an issue with this item</button>
              )}
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2 border-t border-line bg-zinc-50 p-3">
              <Button variant="secondary" size="lg" onClick={() => go(idx - 1)} disabled={idx === 0} icon={<ChevronLeft className="size-5" />} aria-label="Previous" />
              <Button size="lg" onClick={() => (idx === items.length - 1 ? (persist(it.id), setMode('list')) : go(idx + 1))} disabled={!readOnly && v.qty === ''}>
                {idx === items.length - 1 ? 'Review all' : <>Save & next <ChevronRight className="size-5" /></>}
              </Button>
            </div>
          </div>
        )}

        {mode === 'list' && (
          <div className="tile divide-y divide-zinc-100 overflow-hidden">
            {items.map((x, i) => {
              const xv = vals[x.id];
              return (
                <div key={x.id} className={clsx('flex items-center gap-3 px-4 py-2.5', i === idx && 'bg-brand-50/50')}>
                  <button onClick={() => { setIdx(i); setMode('focus'); }} className="min-w-0 flex-1 text-left">
                    <div className="mono text-[13px] font-semibold">{x.rackBin}</div>
                    <div className="truncate text-[13px] text-zinc-600">{x.description}</div>
                    {xv?.note && <div className="truncate text-xs text-amber-700"><AlertTriangle className="mr-1 inline size-3" />{xv.note}</div>}
                  </button>
                  <input
                    type="number" inputMode="decimal" min={0} step="any" disabled={readOnly}
                    value={xv?.qty ?? ''} onChange={(e) => setVal(x.id, { qty: e.target.value })} onBlur={() => persist(x.id)}
                    className={clsx('h-10 w-24 rounded-lg border px-2 text-right text-base font-semibold tabular-nums outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100', xv?.qty === '' ? 'border-amber-300 bg-amber-50' : 'border-zinc-300')}
                  />
                  <span className="w-8 text-xs text-zinc-500">{x.unit}</span>
                  <span className="w-4">{xv && xv.qty !== '' && (xv.saved ? <Check className="size-4 text-emerald-600" /> : <span className="block size-2 rounded-full bg-amber-400" title="Saving…" />)}</span>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            <div className="flex-1 text-[13px] leading-tight">
              <div className="font-medium">{items.length - countedN === 0 ? 'All materials counted' : `${items.length - countedN} left to count`}</div>
              <div className="text-zinc-500">Saved automatically · due {relTime(a.deadlineAt)}</div>
            </div>
            <Button size="lg" variant="success" icon={<Send className="size-4" />} disabled={countedN < items.length} onClick={() => { if (it) persist(it.id); setConfirm(true); }}>Submit</Button>
          </div>
        </div>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => submit.mutate()} loading={submit.isPending || save.isPending}
        title="Submit all counts?" confirmLabel="Submit counts"
        description={`You are submitting ${items.length} counts for ${a.code}. After submitting you can no longer change them. Finance will review the results.`} />
    </>
  );
}
