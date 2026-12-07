import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarClock, CheckSquare, Layers, Square, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtNum, fmtSigned, relTime, toLocalInput } from '../lib/format';
import { Badge, Button, Field, Input, Loading, Modal, Notice, Select, StatusPill, Textarea, useToast } from './ui';

/** Rack group = part of Rack & Bin before the first dash ("30-L-M-N" -> "30", "01-A-01" -> "01"). */
export const rackOf = (rb: string) => (rb || '—').split('-')[0];

/** Shift-click range selection over an ordered id list. */
export function useRangeSelection(order: number[]) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const toggle = (id: number, shift: boolean) => {
    setSel((prev) => {
      const next = new Set(prev);
      if (shift && anchor !== null) {
        const a = order.indexOf(anchor), b = order.indexOf(id);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const on = !prev.has(id);
        order.slice(lo, hi + 1).forEach((x) => (on ? next.add(x) : next.delete(x)));
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(id);
  };
  const setMany = (ids: number[], on: boolean) => setSel((prev) => { const n = new Set(prev); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  return { sel, toggle, setMany, clear: () => setSel(new Set()), setSel };
}

const queryKeysToRefresh = ['session', 'session-items', 'dashboard', 'assignments', 'recounts', 'discrepancies', 'approvals', 'sessions', 'review'];
export function useRefreshWorkflow() {
  const qc = useQueryClient();
  return () => queryKeysToRefresh.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}

// ------------------------------------------------------------------ Assignment builder
export function AssignmentBuilder({ open, onClose, sessionId, type }: { open: boolean; onClose: () => void; sessionId: number; type: 'FIRST' | 'RECOUNT' }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const isRecount = type === 'RECOUNT';
  const items = useQuery({
    queryKey: ['session-items', sessionId, 'builder', type],
    queryFn: () => api.get<any>(`/sessions/${sessionId}/items?status=${isRecount ? 'RECOUNT' : 'UNASSIGNED'}&pageSize=5000`),
    enabled: open,
  });
  const recounts = useQuery({ queryKey: ['recounts', sessionId, 'pending'], queryFn: () => api.get<any[]>(`/recounts?status=PENDING&sessionId=${sessionId}`), enabled: open && isRecount });
  const counters = useQuery({ queryKey: ['counters', 'active'], queryFn: () => api.get<any[]>('/counters?active=1'), enabled: open });

  const rows: any[] = items.data?.rows ?? [];
  const order = useMemo(() => rows.map((r) => r.id), [rows]);
  const { sel, toggle, setMany, clear } = useRangeSelection(order);
  const [rackFilter, setRackFilter] = useState<string>('');
  const [counterId, setCounterId] = useState('');
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [startAt, setStartAt] = useState(() => toLocalInput(new Date(Date.now() + 3600_000)));
  const [deadlineAt, setDeadlineAt] = useState(() => toLocalInput(new Date(Date.now() + 8 * 3600_000)));
  const [title, setTitle] = useState('');

  const session = useQuery({ queryKey: ['session', sessionId], queryFn: () => api.get<any>(`/sessions/${sessionId}`), enabled: open });
  useEffect(() => {
    if (!open) return;
    clear(); setCounterId(''); setTitle(''); setRackFilter('');
    // follow the session's planned schedule when it is still ahead
    const s = session.data;
    const planned = s?.scheduledStartAt ? new Date(s.scheduledStartAt) : null;
    if (planned && planned.getTime() > Date.now() + 60_000) {
      setMode('schedule');
      setStartAt(toLocalInput(planned));
      setDeadlineAt(toLocalInput(s.plannedEndAt ? new Date(s.plannedEndAt) : new Date(planned.getTime() + 8 * 3600_000)));
    } else {
      setMode('now');
      setDeadlineAt(toLocalInput(s?.plannedEndAt && new Date(s.plannedEndAt).getTime() > Date.now() ? new Date(s.plannedEndAt) : new Date(Date.now() + 8 * 3600_000)));
    }
  }, [open, session.data?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const g: { rack: string; ids: number[]; sloc: string }[] = [];
    rows.forEach((r) => {
      const rack = `${r.sloc}·${rackOf(r.rackBin)}`;
      const last = g[g.length - 1];
      if (last && last.rack === rack) last.ids.push(r.id);
      else g.push({ rack, ids: [r.id], sloc: r.sloc });
    });
    return g;
  }, [rows]);

  // previous counters of selected recount items are ineligible
  const prevBySessionItem = useMemo(() => new Map((recounts.data ?? []).map((r) => [r.sessionItemId, (r.previousCounters ?? '').split(',')])), [recounts.data]);
  const excluded = useMemo(() => {
    const s = new Set<string>();
    if (isRecount) sel.forEach((id) => prevBySessionItem.get(id)?.forEach((u: string) => s.add(u)));
    return s;
  }, [sel, prevBySessionItem, isRecount]);

  const selectedRacks = useMemo(() => new Set(rows.filter((r) => sel.has(r.id)).map((r) => `${r.sloc}·${rackOf(r.rackBin)}`)), [rows, sel]);
  const partialGroups = groups.filter((g) => selectedRacks.has(g.rack) && !g.ids.every((i) => sel.has(i)));
  const gaps = useMemo(() => {
    // count separate selected runs in source order — more than one run means non-contiguous racks
    let runs = 0, inRun = false;
    order.forEach((id) => { if (sel.has(id)) { if (!inRun) runs++; inRun = true; } else inRun = false; });
    return runs;
  }, [order, sel]);

  const visible = rackFilter ? rows.filter((r) => `${r.sloc}·${rackOf(r.rackBin)}` === rackFilter) : rows;
  const chosenCounter = counters.data?.find((c) => String(c.id) === counterId);
  const credWarn = chosenCounter && new Date(chosenCounter.validUntil) < new Date(deadlineAt);

  const create = useMutation({
    mutationFn: () => api.post(`/sessions/${sessionId}/assignments`, {
      counterId: Number(counterId),
      sessionItemIds: order.filter((id) => sel.has(id)),
      startAt: mode === 'now' ? new Date().toISOString() : new Date(startAt).toISOString(),
      deadlineAt: new Date(deadlineAt).toISOString(),
      type,
      title: title || undefined,
    }),
    onSuccess: (r: any) => {
      toast.ok(`${r.assignmentCode} created`, mode === 'now' ? 'The Counter can start immediately.' : `Activates automatically at ${fmtDateTime(startAt)}.`);
      refresh();
      onClose();
    },
    onError: (e) => toast.err(e, 'Could not create assignment'),
  });

  return (
    <Modal open={open} onClose={onClose} size="xl"
      title={isRecount ? 'Assign recount' : 'New Counter assignment'}
      description={isRecount ? 'Select items with a pending recount. Counters who already counted an item are not eligible.' : 'Select materials manually in Rack & Bin order. Click a rack header to take the whole rack; Shift-click selects a range.'}
      footer={<>
        <span className="mr-auto self-center text-[13px] text-zinc-500">{sel.size} selected</span>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!sel.size || !counterId || (!!chosenCounter && excluded.has(chosenCounter.username))}>
          {mode === 'now' ? 'Create & activate' : 'Schedule assignment'}
        </Button>
      </>}
    >
      {items.isLoading ? <Loading /> : !rows.length ? (
        <Notice>{isRecount ? 'There are no pending recount requests in this session.' : 'Every material in this session is already assigned. Add more materials from the Materials tab.'}</Notice>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <button onClick={() => setRackFilter('')} className={clsx('rounded-md px-2 py-1 text-xs font-medium', !rackFilter ? 'bg-ink-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200')}>All racks</button>
              {groups.map((g, i) => {
                const all = g.ids.every((id) => sel.has(id));
                const some = !all && g.ids.some((id) => sel.has(id));
                return (
                  <button key={g.rack + i} onClick={() => setRackFilter(rackFilter === g.rack ? '' : g.rack)}
                    className={clsx('rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset', rackFilter === g.rack ? 'bg-ink-900 text-white ring-ink-900' : all ? 'bg-brand-600 text-white ring-brand-600' : some ? 'bg-brand-50 text-brand-700 ring-brand-300' : 'bg-white text-zinc-600 ring-zinc-200 hover:bg-zinc-50')}>
                    {g.rack.replace('·', ' · Rack ')} <span className="opacity-70">({g.ids.length})</span>
                  </button>
                );
              })}
            </div>
            <div className="max-h-[52vh] overflow-y-auto rounded-lg border border-line scroll-thin">
              <table className="tbl">
                <thead><tr><th className="w-8" /><th>Rack & Bin</th><th>Mat Code</th><th>Description</th><th>Unit</th>{isRecount && <th>Counted by</th>}</tr></thead>
                <tbody>
                  {groups.filter((g) => !rackFilter || g.rack === rackFilter).map((g, gi) => {
                    const all = g.ids.every((id) => sel.has(id));
                    return [
                      <tr key={`h${gi}`} className="cursor-pointer" onClick={() => setMany(g.ids, !all)}>
                        <td colSpan={isRecount ? 6 : 5} className="!bg-zinc-50 !py-1.5 text-xs font-semibold text-zinc-600">
                          <span className="inline-flex items-center gap-2">{all ? <CheckSquare className="size-4 text-brand-600" /> : <Square className="size-4 text-zinc-400" />}<Layers className="size-3.5" /> {g.rack.replace('·', ' · Rack ')} — {g.ids.length} items</span>
                        </td>
                      </tr>,
                      ...visible.filter((r) => g.ids.includes(r.id)).map((r) => (
                        <tr key={r.id} className={clsx('cursor-pointer select-none', sel.has(r.id) && 'selected')} onClick={(e) => toggle(r.id, e.shiftKey)}>
                          <td><input type="checkbox" readOnly checked={sel.has(r.id)} className="size-4 accent-brand-600" /></td>
                          <td className="mono font-medium">{r.rackBin || '—'}</td>
                          <td className="mono text-zinc-600">{r.matCode}</td>
                          <td className="max-w-[280px] truncate">{r.description}</td>
                          <td className="text-zinc-500">{r.unit}</td>
                          {isRecount && <td className="mono text-xs text-zinc-500">{prevBySessionItem.get(r.id)?.join(', ')}</td>}
                        </tr>
                      )),
                    ];
                  })}
                </tbody>
              </table>
            </div>
            {(partialGroups.length > 0 || gaps > 1) && !isRecount && (
              <div className="mt-3">
                <Notice tone="warning">
                  {partialGroups.length > 0 && <>Rack{partialGroups.length > 1 ? 's' : ''} <b>{partialGroups.map((g) => g.rack.split('·')[1]).join(', ')}</b> {partialGroups.length > 1 ? 'are' : 'is'} only partly selected. </>}
                  {gaps > 1 && <>The selection has {gaps} separate blocks in Rack & Bin order. </>}
                  Splitting racks between Counters can disrupt physical counting — continue only if intended.
                </Notice>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <Field label="Counter" hint={isRecount && excluded.size ? `Not eligible: ${[...excluded].join(', ')}` : 'Only Counters with valid temporary logins are listed.'}>
              <Select value={counterId} onChange={(e) => setCounterId(e.target.value)}>
                <option value="">Select a Counter…</option>
                {counters.data?.map((c) => (
                  <option key={c.id} value={c.id} disabled={excluded.has(c.username)}>
                    {c.username} — {c.fullName}{c.openAssignments ? ` · ${c.openAssignments} open` : ''}{excluded.has(c.username) ? ' (counted these items)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            {chosenCounter && (
              <div className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                Login valid until <b>{fmtDateTime(chosenCounter.validUntil)}</b> ({relTime(chosenCounter.validUntil)})
              </div>
            )}
            <div>
              <span className="label">Start</span>
              <div className="grid grid-cols-2 gap-2">
                {(['now', 'schedule'] as const).map((m) => (
                  <button key={m} onClick={() => setMode(m)} className={clsx('flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[13px] font-medium', mode === m ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-zinc-300 text-zinc-600 hover:bg-zinc-50')}>
                    {m === 'now' ? <><Zap className="size-4" /> Now</> : <><CalendarClock className="size-4" /> Schedule</>}
                  </button>
                ))}
              </div>
            </div>
            {mode === 'schedule' && <Field label="Activates at" hint="The Counter sees the materials only from this time."><Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>}
            <Field label="Deadline"><Input type="datetime-local" value={deadlineAt} onChange={(e) => setDeadlineAt(e.target.value)} /></Field>
            {credWarn && <Notice tone="warning">This Counter's login expires before the deadline. Extend it on the Counters page.</Notice>}
            <Field label="Label (optional)"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Racks 28–29" /></Field>
            {chosenCounter && excluded.has(chosenCounter.username) && <Notice tone="warning">{chosenCounter.username} already counted some selected items and cannot recount them.</Notice>}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ Item history
export function ItemHistoryModal({ itemId, onClose }: { itemId: number | null; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['session-items', 'history', itemId], queryFn: () => api.get<any>(`/session-items/${itemId}/history`), enabled: !!itemId });
  const it = data?.item;
  return (
    <Modal open={!!itemId} onClose={onClose} size="lg" title={it ? it.description : 'Item history'} description={it ? `${it.matCode} · ${it.plant}/${it.sloc} · Rack & Bin ${it.rackBin} · ${data.item.sessionCode}` : undefined}>
      {isLoading || !data ? <Loading /> : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Book balance', `${fmtNum(it.bookQty)} ${it.unit}`], ['Latest count', it.finalQty === null ? '—' : `${fmtNum(it.finalQty)} ${it.unit}`], ['Attempts', it.attempts], ['Status', <StatusPill key="s" status={it.status} />]].map(([l, v]) => (
              <div key={l as string} className="rounded-lg bg-zinc-50 px-3 py-2"><div className="text-xs text-zinc-500">{l}</div><div className="mt-0.5 font-semibold">{v}</div></div>
            ))}
          </div>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Count attempts</h4>
            {!data.counts.length ? <p className="text-sm text-zinc-500">Not counted yet.</p> : (
              <ol className="relative space-y-3 border-l-2 border-zinc-200 pl-5">
                {data.counts.map((c: any) => (
                  <li key={c.id} className="relative">
                    <span className="absolute top-1 -left-[27px] grid size-3 place-items-center rounded-full bg-white ring-2 ring-brand-500" />
                    <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
                      <b>Attempt {c.attempt}</b>
                      <span>Counted <b className="tabular-nums">{fmtNum(c.countedQty)}</b></span>
                      <span className={Number(c.shortQty) === 0 ? 'text-emerald-700' : 'text-red-700'}>Short {fmtNum(c.shortQty)}</span>
                    </div>
                    <div className="text-xs text-zinc-500"><span className="mono">{c.counter}</span> ({c.counterName}) · {c.assignmentCode} · {fmtDateTime(c.submittedAt)}</div>
                    {c.remarks && <div className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">“{c.remarks}”</div>}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {data.recounts.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold">Recount requests</h4>
              {data.recounts.map((r: any) => (
                <div key={r.id} className="flex items-center justify-between border-b border-zinc-100 py-1.5 text-[13px]">
                  <span>{r.reason} <span className="text-zinc-400">— {r.requestedBy}, {fmtDateTime(r.requestedAt)}</span></span>
                  <StatusPill status={r.status} />
                </div>
              ))}
            </div>
          )}
          {data.discrepancy && (
            <div className="rounded-lg border border-line p-3 text-[13px]">
              <div className="mb-1 flex items-center justify-between"><b>Discrepancy #{data.discrepancy.discrepancy_id}</b><StatusPill status={data.discrepancy.status} /></div>
              <div>Difference {fmtSigned(data.discrepancy.difference)} {it.unit} · value {fmtMoney(data.discrepancy.value_difference)}</div>
              {data.discrepancy.resolution_note && <div className="mt-1 text-zinc-600">{data.discrepancy.resolution_note}</div>}
            </div>
          )}
          {data.approvals.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold">Stock adjustment approvals</h4>
              {data.approvals.map((a: any) => (
                <div key={a.id} className="border-b border-zinc-100 py-2 text-[13px]">
                  <div className="flex items-center justify-between"><span>{fmtNum(a.previousQty)} → <b>{fmtNum(a.proposedQty)}</b> · proposed by {a.requestedBy}</span><StatusPill status={a.decision} /></div>
                  <div className="text-zinc-500">{a.justification}</div>
                  {a.decidedBy && <div className="text-xs text-zinc-500">Decided by {a.decidedBy} · {fmtDateTime(a.decidedAt)}{a.remarks ? ` — “${a.remarks}”` : ''}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ Resolve discrepancy
export function ResolveModal({ disc, onClose }: { disc: any | null; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [resolution, setResolution] = useState<'PROPOSE_ADJUSTMENT' | 'ACCEPT_BOOK'>('PROPOSE_ADJUSTMENT');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState('');
  useEffect(() => { if (disc) { setResolution('PROPOSE_ADJUSTMENT'); setNote(''); setQty(String(disc.countedQty)); } }, [disc]);
  const m = useMutation({
    mutationFn: () => api.post(`/discrepancies/${disc.id}/resolve`, { resolution, note, proposedQty: resolution === 'PROPOSE_ADJUSTMENT' ? Number(qty) : undefined }),
    onSuccess: () => { toast.ok(resolution === 'ACCEPT_BOOK' ? 'Discrepancy closed' : 'Adjustment sent for Branch Manager approval'); refresh(); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!disc) return null;
  const change = Number(qty) - Number(disc.bookQty);
  return (
    <Modal open onClose={onClose} title="Resolve discrepancy" description={`${disc.matCode} · ${disc.description}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending} disabled={note.trim().length < 5 || (resolution === 'PROPOSE_ADJUSTMENT' && (qty === '' || Number(qty) < 0))}>{resolution === 'ACCEPT_BOOK' ? 'Close discrepancy' : 'Send for approval'}</Button></>}>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-lg bg-zinc-50 py-2"><div className="text-xs text-zinc-500">Book</div><b className="tabular-nums">{fmtNum(disc.bookQty)}</b></div>
        <div className="rounded-lg bg-zinc-50 py-2"><div className="text-xs text-zinc-500">Counted (attempt {disc.attempts})</div><b className="tabular-nums">{fmtNum(disc.countedQty)}</b></div>
        <div className="rounded-lg bg-red-50 py-2 text-red-800"><div className="text-xs">Difference</div><b className="tabular-nums">{fmtSigned(disc.difference)}</b></div>
      </div>
      <div className="space-y-2">
        {([
          ['PROPOSE_ADJUSTMENT', 'Propose official stock adjustment', 'Book balance will change after the Branch Manager approves.'],
          ['ACCEPT_BOOK', 'Keep book balance (counting/recording error)', 'Closes the discrepancy; no stock change. Explain why.'],
        ] as const).map(([k, t, d]) => (
          <label key={k} className={clsx('flex cursor-pointer gap-3 rounded-lg border p-3', resolution === k ? 'border-brand-500 bg-brand-50/50' : 'border-zinc-200 hover:bg-zinc-50')}>
            <input type="radio" className="mt-1 accent-brand-600" checked={resolution === k} onChange={() => setResolution(k)} />
            <span><span className="block text-sm font-medium">{t}</span><span className="text-xs text-zinc-500">{d}</span></span>
          </label>
        ))}
      </div>
      {resolution === 'PROPOSE_ADJUSTMENT' && (
        <Field label="Adjust book balance to" className="mt-4" hint={`Change ${fmtSigned(change)} · value ${fmtMoney(change * Number(disc.unitPrice))}`}>
          <Input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
      )}
      <Field label={resolution === 'ACCEPT_BOOK' ? 'Reason' : 'Justification'} className="mt-4">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={resolution === 'ACCEPT_BOOK' ? 'e.g. Items found in receiving bay after count' : 'e.g. Damaged stock written off – incident report IR-114'} />
      </Field>
    </Modal>
  );
}

// ------------------------------------------------------------------ Request recount
export function RecountModal({ items, onClose, maxAttempts }: { items: any[] | null; onClose: () => void; maxAttempts?: number }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [items]);
  const m = useMutation({
    mutationFn: () => api.post('/recounts', { sessionItemIds: items!.map((i) => i.id), reason }),
    onSuccess: () => { toast.ok(`Recount requested for ${items!.length} item(s)`, 'Assign it to a different Counter from the Recounts tab.'); refresh(); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!items) return null;
  const maxed = maxAttempts ? items.filter((i) => i.attempts >= maxAttempts) : [];
  return (
    <Modal open onClose={onClose} title={`Request recount (${items.length})`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending} disabled={reason.trim().length < 3 || maxed.length > 0}>Request recount</Button></>}>
      <p className="text-sm text-zinc-600">The original Counter will not be able to perform the recount. Earlier count results are kept.</p>
      {maxed.length > 0 && <div className="mt-3"><Notice tone="warning">{maxed.length} item(s) already used all {maxAttempts} attempts — resolve them instead.</Notice></div>}
      <div className="mt-3 max-h-40 overflow-y-auto rounded-lg border border-line text-[13px] scroll-thin">
        {items.map((i) => <div key={i.id} className="flex justify-between border-b border-zinc-100 px-3 py-1.5"><span className="mono">{i.rackBin}</span><span className="truncate pl-3">{i.description}</span><Badge>{i.attempts} done</Badge></div>)}
      </div>
      <Field label="Reason" className="mt-4"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Large variance on high-value item" /></Field>
    </Modal>
  );
}


