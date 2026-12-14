import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarClock, CheckSquare, Layers, Square, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, fmtSigned, matNo, relTime, toLocalInput } from '../lib/format';
import { Badge, Button, Field, Input, Loading, Modal, Notice, Select, StatusPill, Textarea, useToast } from './ui';
import './workflow.css';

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

/** "Start now" or "Schedule" choice used by both assignment modals. */
function StartMode({ mode, onChange }: { mode: 'now' | 'schedule'; onChange: (m: 'now' | 'schedule') => void }) {
  return (
    <div>
      <span className="label">Start</span>
      <div className="start-mode">
        {(['now', 'schedule'] as const).map((m) => (
          <button key={m} onClick={() => onChange(m)} className={clsx('start-mode-btn', mode === m && 'is-active')}>
            {m === 'now' ? <><Zap className="size-4" /> Now</> : <><CalendarClock className="size-4" /> Schedule</>}
          </button>
        ))}
      </div>
    </div>
  );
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
    // count the separate runs of selected items; more than one means the racks aren't next to each other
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
        <span className="modal-footer-count">{sel.size} selected</span>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!sel.size || !counterId || (!!chosenCounter && excluded.has(chosenCounter.username))}>
          {mode === 'now' ? 'Create & activate' : 'Schedule assignment'}
        </Button>
      </>}
    >
      {items.isLoading ? <Loading /> : !rows.length ? (
        <Notice>{isRecount ? 'There are no pending recount requests in this session.' : 'Every material in this session is already assigned. Add more materials from the Materials tab.'}</Notice>
      ) : (
        <div className="builder">
          <div className="builder-main">
            <div className="rack-chips">
              <button onClick={() => setRackFilter('')} className={clsx('rack-chip all-racks', !rackFilter && 'is-filter')}>All racks</button>
              {groups.map((g, i) => {
                const all = g.ids.every((id) => sel.has(id));
                const some = !all && g.ids.some((id) => sel.has(id));
                return (
                  <button key={g.rack + i} onClick={() => setRackFilter(rackFilter === g.rack ? '' : g.rack)}
                    className={clsx('rack-chip', rackFilter === g.rack ? 'is-filter' : all ? 'is-all' : some && 'is-some')}>
                    {g.rack.replace('·', ' · Rack ')} <span className="rack-chip-count">({g.ids.length})</span>
                  </button>
                );
              })}
            </div>
            <div className="builder-table scroll-thin">
              <table className="tbl">
                <thead><tr><th className="w-8" /><th>Rack & Bin</th><th>Mat Code</th><th>Description</th><th>Unit</th>{isRecount && <th>Counted by</th>}</tr></thead>
                <tbody>
                  {groups.filter((g) => !rackFilter || g.rack === rackFilter).map((g, gi) => {
                    const all = g.ids.every((id) => sel.has(id));
                    return [
                      <tr key={`h${gi}`} className="rack-row" onClick={() => setMany(g.ids, !all)}>
                        <td colSpan={isRecount ? 6 : 5}>
                          <span className="rack-row-label">{all ? <CheckSquare className="rack-check is-on" /> : <Square className="rack-check" />}<Layers className="size-3.5" /> {g.rack.replace('·', ' · Rack ')} — {g.ids.length} items</span>
                        </td>
                      </tr>,
                      ...visible.filter((r) => g.ids.includes(r.id)).map((r) => (
                        <tr key={r.id} className={clsx('pick-row', sel.has(r.id) && 'selected')} onClick={(e) => toggle(r.id, e.shiftKey)}>
                          <td><input type="checkbox" readOnly checked={sel.has(r.id)} className="row-check" /></td>
                          <td className="mono font-medium">{r.rackBin || '—'}</td>
                          <td className="mono text-zinc-600">{matNo(r.matCode)}</td>
                          <td className="cell-desc">{r.description}</td>
                          <td className="wf-muted">{r.unit}</td>
                          {isRecount && <td className="mono wf-meta">{prevBySessionItem.get(r.id)?.join(', ')}</td>}
                        </tr>
                      )),
                    ];
                  })}
                </tbody>
              </table>
            </div>
            {(partialGroups.length > 0 || gaps > 1) && !isRecount && (
              <div className="wf-gap">
                <Notice tone="warning">
                  {partialGroups.length > 0 && <>Rack{partialGroups.length > 1 ? 's' : ''} <b>{partialGroups.map((g) => g.rack.split('·')[1]).join(', ')}</b> {partialGroups.length > 1 ? 'are' : 'is'} only partly selected. </>}
                  {gaps > 1 && <>The selection has {gaps} separate blocks in Rack & Bin order. </>}
                  Splitting racks between Counters can disrupt physical counting — continue only if intended.
                </Notice>
              </div>
            )}
          </div>

          <div className="wf-side">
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
              <div className="wf-info">
                Login valid until <b>{fmtDateTime(chosenCounter.validUntil)}</b> ({relTime(chosenCounter.validUntil)})
              </div>
            )}
            <StartMode mode={mode} onChange={setMode} />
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

// ------------------------------------------------------------------ Divide the list evenly among Counters
/** Same split as the server: consecutive blocks in Rack & Bin order, sizes differ by at most one. */
export function splitEvenly<T>(list: T[], parts: number): T[][] {
  if (parts <= 0) return [];
  const base = Math.floor(list.length / parts);
  const extra = list.length % parts;
  const out: T[][] = [];
  let at = 0;
  for (let i = 0; i < parts; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(list.slice(at, at + size));
    at += size;
  }
  return out;
}

export function SplitAssignmentModal({ open, onClose, sessionId }: { open: boolean; onClose: () => void; sessionId: number }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const items = useQuery({
    queryKey: ['session-items', sessionId, 'split'],
    queryFn: () => api.get<any>(`/sessions/${sessionId}/items?status=UNASSIGNED&pageSize=5000`),
    enabled: open,
  });
  const counters = useQuery({ queryKey: ['counters', 'active'], queryFn: () => api.get<any[]>('/counters?active=1'), enabled: open });
  const session = useQuery({ queryKey: ['session', sessionId], queryFn: () => api.get<any>(`/sessions/${sessionId}`), enabled: open });
  const rows: any[] = items.data?.rows ?? [];
  const list: any[] = (counters.data ?? []).filter((c) => c.credentialStatus === 'ACTIVE' && new Date(c.validUntil) > new Date());

  const [picked, setPicked] = useState<number[]>([]);
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [startAt, setStartAt] = useState(() => toLocalInput(new Date(Date.now() + 3600_000)));
  const [deadlineAt, setDeadlineAt] = useState(() => toLocalInput(new Date(Date.now() + 8 * 3600_000)));

  useEffect(() => {
    if (!open) return;
    setPicked([]);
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

  // keep the chosen Counters in list order so the preview matches what is saved
  const chosen = list.filter((c) => picked.includes(c.id));
  const blocks = splitEvenly(rows, chosen.length);
  const start = mode === 'now' ? new Date() : new Date(startAt);
  const deadline = new Date(deadlineAt);
  const windowError = !deadlineAt ? 'Choose a deadline' : deadline <= start ? 'The deadline must be after the start' : null;
  const expiring = chosen.filter((c) => new Date(c.validUntil) < deadline);
  const tooMany = chosen.length > rows.length;
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const run = useMutation({
    mutationFn: () => api.post<any>(`/sessions/${sessionId}/assignments/split`, {
      counterIds: chosen.map((c) => c.id),
      startAt: start.toISOString(),
      deadlineAt: deadline.toISOString(),
    }),
    onSuccess: (r) => {
      toast.ok(`List divided among ${r.assignments.length} Counter${r.assignments.length === 1 ? '' : 's'}`,
        mode === 'now' ? `${r.total.toLocaleString()} materials. Counting can start now.` : `${r.total.toLocaleString()} materials. Starts ${fmtDateTime(start)}.`);
      refresh();
      onClose();
    },
    onError: (e) => toast.err(e, 'Could not divide the list'),
  });

  return (
    <Modal open={open} onClose={onClose} size="xl" title="Divide among Counters"
      description="Choose the Counters. The remaining material list is split into equal parts in Rack & Bin order, one part per Counter."
      footer={<>
        <span className="modal-footer-count">
          {chosen.length ? `${rows.length.toLocaleString()} materials → ${chosen.length} Counter${chosen.length === 1 ? '' : 's'}` : 'Choose at least one Counter'}
        </span>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => run.mutate()} loading={run.isPending} disabled={!chosen.length || !!windowError || tooMany || !rows.length}>
          {mode === 'now' ? 'Divide & start' : 'Divide & schedule'}
        </Button>
      </>}>
      {items.isLoading || counters.isLoading ? <Loading /> : !rows.length ? (
        <Notice>Every material in this stock count is already assigned.</Notice>
      ) : (
        <div className="split">
          <div className="split-main">
            <section>
              <div className="split-head">
                <h4 className="wf-heading">Counters</h4>
                {list.length > 0 && (
                  <button className="split-select-all" onClick={() => setPicked(picked.length === list.length ? [] : list.map((c) => c.id))}>
                    {picked.length === list.length ? 'Clear' : 'Select all'}
                  </button>
                )}
              </div>
              {!list.length ? <Notice tone="warning">No Counter has a valid login right now. Issue Counter logins first.</Notice> : (
                <div className="split-counters">
                  {list.map((c) => {
                    const on = picked.includes(c.id);
                    return (
                      <button key={c.id} type="button" onClick={() => toggle(c.id)}
                        className={clsx('counter-option', on && 'is-on')}>
                        <span className="counter-option-check">{on && <CheckSquare className="size-3.5" />}</span>
                        <span className="counter-option-text">
                          <span className="counter-option-name">{c.fullName}</span>
                          <span className="counter-option-meta"><span className="mono">{c.username}</span> · login until {fmtDateTime(c.validUntil)}{c.openAssignments ? ` · ${c.openAssignments} open` : ''}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {chosen.length > 0 && (
              <section>
                <h4 className="wf-heading">How the list is divided</h4>
                <div className="wf-table-frame">
                  <table className="tbl">
                    <thead><tr><th>Part</th><th>Counter</th><th className="num">Materials</th><th>Rack & Bin range</th></tr></thead>
                    <tbody>
                      {chosen.map((c, i) => {
                        const b = blocks[i] ?? [];
                        return (
                          <tr key={c.id}>
                            <td className="split-part">{i + 1}</td>
                            <td><div>{c.fullName}</div><div className="mono wf-meta">{c.username}</div></td>
                            <td className="num split-count">{b.length.toLocaleString()}</td>
                            <td className="mono split-range">{b.length ? `${b[0].sloc} ${b[0].rackBin} → ${b[b.length - 1].sloc} ${b[b.length - 1].rackBin}` : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {tooMany && <div className="wf-gap"><Notice tone="warning">There are only {rows.length} materials left — choose at most {rows.length} Counters.</Notice></div>}
              </section>
            )}
          </div>

          <div className="wf-side">
            <div className="tile split-total">
              <div className="split-total-caption">Materials to divide</div>
              <div className="split-total-value">{rows.length.toLocaleString()}</div>
              <div className="split-total-caption">{chosen.length ? `About ${Math.ceil(rows.length / chosen.length).toLocaleString()} each` : 'Not yet assigned to anyone'}</div>
            </div>
            <StartMode mode={mode} onChange={setMode} />
            {mode === 'schedule' && <Field label="Starts at" hint="Counters see their part only from this time."><Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>}
            <Field label="Deadline" error={windowError ?? undefined}><Input type="datetime-local" value={deadlineAt} onChange={(e) => setDeadlineAt(e.target.value)} /></Field>
            {expiring.length > 0 && <Notice tone="warning">{expiring.map((c) => c.username).join(', ')}: login expires before the deadline. Extend it on the Counter logins page.</Notice>}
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
    <Modal open={!!itemId} onClose={onClose} size="lg" title={it ? it.description : 'Item history'} description={it ? `${matNo(it.matCode)} · ${it.plant}/${it.sloc} · Rack & Bin ${it.rackBin} · ${data.item.sessionCode}` : undefined}>
      {isLoading || !data ? <Loading /> : (
        <div className="history">
          <div className="history-facts">
            {[['Book balance at count', `${fmtNum(it.bookQty)} ${it.unit}`], ['Latest count', it.finalQty === null ? '—' : `${fmtNum(it.finalQty)} ${it.unit}`], ['Attempts', it.attempts], ['Status', <StatusPill key="s" status={it.status} />]].map(([l, v]) => (
              <div key={l as string} className="history-fact"><div className="wf-meta">{l}</div><div className="history-fact-value">{v}</div></div>
            ))}
          </div>
          <div>
            <h4 className="wf-heading">Count attempts</h4>
            {!data.counts.length ? <p className="history-empty">Not counted yet.</p> : (
              <ol className="timeline">
                {data.counts.map((c: any) => (
                  <li key={c.id} className="timeline-item">
                    <span className="timeline-dot" />
                    <div className="timeline-line">
                      <b>Attempt {c.attempt}</b>
                      <span>Counted <b className="tabular-nums">{fmtNum(c.countedQty)}</b></span>
                      <span className={Number(c.shortQty) === 0 ? 'short-ok' : 'short-bad'}>Short {fmtNum(c.shortQty)}</span>
                    </div>
                    <div className="wf-meta"><span className="mono">{c.counter}</span> ({c.counterName}) · {c.assignmentCode} · {fmtDateTime(c.submittedAt)}</div>
                    {c.remarks && <div className="timeline-remark">“{c.remarks}”</div>}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {data.recounts.length > 0 && (
            <div>
              <h4 className="wf-heading">Recount requests</h4>
              {data.recounts.map((r: any) => (
                <div key={r.id} className="history-row">
                  <span>{r.reason} <span className="history-row-by">— {r.requestedBy}, {fmtDateTime(r.requestedAt)}</span></span>
                  <StatusPill status={r.status} />
                </div>
              ))}
            </div>
          )}
          {data.discrepancy && (
            <div className="history-box">
              <div className="history-box-head"><b>Discrepancy #{data.discrepancy.discrepancy_id}</b><StatusPill status={data.discrepancy.status} /></div>
              <div>Difference {fmtSigned(data.discrepancy.difference)} {it.unit} · value {fmtMoney(data.discrepancy.value_difference)}</div>
              {data.discrepancy.resolution_note && <div className="history-box-note">{data.discrepancy.resolution_note}</div>}
            </div>
          )}
          {data.approvals.length > 0 && (
            <div>
              <h4 className="wf-heading">Stock adjustment approvals</h4>
              {data.approvals.map((a: any) => (
                <div key={a.id} className="history-approval">
                  <div className="history-approval-head"><span>{fmtNum(a.previousQty)} → <b>{fmtNum(a.proposedQty)}</b> · proposed by {a.requestedBy}</span><StatusPill status={a.decision} /></div>
                  <div className="wf-muted">{a.justification}</div>
                  {a.decidedBy && <div className="wf-meta">Decided by {a.decidedBy} · {fmtDateTime(a.decidedAt)}{a.remarks ? ` — “${a.remarks}”` : ''}</div>}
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
type Decision = 'RECOUNT' | 'PROPOSE_ADJUSTMENT' | 'ACCEPT_BOOK';

/**
 * Decide what to do with a discrepancy: count it again (a different Counter), change the book balance
 * (Branch Manager approves), or keep the book balance. `disc` needs id (discrepancy), sessionItemId and attempts.
 */
export function ResolveModal({ disc, onClose }: { disc: any | null; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const { can } = useAuth();
  const cfg = useQuery({ queryKey: ['config'], queryFn: () => api.get<any[]>('/config'), enabled: !!disc });
  const maxAttempts = Number(cfg.data?.find((c) => c.key === 'max_count_attempts')?.value ?? 3);
  const recountAllowed = !!disc?.sessionItemId && can('recount.manage');
  const recountLeft = recountAllowed && Number(disc?.attempts ?? 0) < maxAttempts;
  const [resolution, setResolution] = useState<Decision>('PROPOSE_ADJUSTMENT');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState('');
  useEffect(() => { if (disc) { setResolution('PROPOSE_ADJUSTMENT'); setNote(''); setQty(String(disc.countedQty)); } }, [disc]);
  // a first or second count that differs is most often a counting slip: suggest counting again
  useEffect(() => { if (disc && cfg.data) setResolution(recountLeft ? 'RECOUNT' : 'PROPOSE_ADJUSTMENT'); }, [disc, cfg.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useMutation({
    mutationFn: () => resolution === 'RECOUNT'
      ? api.post('/recounts', { sessionItemIds: [disc.sessionItemId], reason: note })
      : api.post(`/discrepancies/${disc.id}/resolve`, { resolution, note, proposedQty: resolution === 'PROPOSE_ADJUSTMENT' ? Number(qty) : undefined }),
    onSuccess: () => {
      if (resolution === 'RECOUNT') toast.ok('Sent for a recount', 'Next, give it to a different Counter: open the Recounts tab on the Counter assignments page.');
      else toast.ok(resolution === 'ACCEPT_BOOK' ? 'Book balance kept — discrepancy closed' : 'New balance sent to the Branch Manager for approval');
      refresh(); onClose();
    },
    onError: (e) => toast.err(e),
  });
  if (!disc) return null;
  const change = Number(qty) - Number(disc.bookQty);
  const options: [Decision, string, string][] = [
    ...(recountAllowed ? [['RECOUNT', 'Count it again', recountLeft
      ? `A different Counter counts it again before you decide. This would be count ${Number(disc.attempts) + 1} of ${maxAttempts}.`
      : `All ${maxAttempts} counts have been used — choose one of the options below.`] as [Decision, string, string]] : []),
    ['PROPOSE_ADJUSTMENT', 'Change the book balance', 'The stock really is different. The new balance applies after the Branch Manager approves it.'],
    ['ACCEPT_BOOK', 'Keep the book balance', 'The count or the recording was wrong. Closes the discrepancy without changing stock.'],
  ];
  const submitLabel = resolution === 'RECOUNT' ? 'Send for recount' : resolution === 'ACCEPT_BOOK' ? 'Close discrepancy' : 'Send for approval';
  return (
    <Modal open onClose={onClose} title="Decide what to do" description={`${matNo(disc.matCode)} · ${disc.description}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending} disabled={note.trim().length < 5 || (resolution === 'RECOUNT' && !recountLeft) || (resolution === 'PROPOSE_ADJUSTMENT' && (qty === '' || Number(qty) < 0))}>{submitLabel}</Button></>}>
      <div className="resolve-compare">
        <div className="resolve-cell"><div className="wf-meta">Book</div><b className="tabular-nums">{fmtNum(disc.bookQty)}</b></div>
        <div className="resolve-cell"><div className="wf-meta">Counted (count {disc.attempts} of {maxAttempts})</div><b className="tabular-nums">{fmtNum(disc.countedQty)}</b></div>
        <div className="resolve-cell is-diff"><div className="wf-meta">Difference</div><b className="tabular-nums">{fmtSigned(disc.difference)}</b></div>
      </div>
      <div className="resolve-options">
        {options.map(([k, t, d]) => {
          const off = k === 'RECOUNT' && !recountLeft;
          return (
            <label key={k} className={clsx('resolve-option', resolution === k && 'is-active', off && 'is-disabled')}>
              <input type="radio" className="resolve-radio" disabled={off} checked={resolution === k} onChange={() => setResolution(k)} />
              <span><span className="resolve-option-title">{t}{k === 'RECOUNT' && recountLeft && <span className="resolve-suggested">Suggested</span>}</span><span className="wf-meta">{d}</span></span>
            </label>
          );
        })}
      </div>
      {resolution === 'PROPOSE_ADJUSTMENT' && (
        <Field label="Adjust book balance to" className="wf-field-gap" hint={`Change ${fmtSigned(change)} · value ${fmtMoney(change * Number(disc.unitPrice))}`}>
          <Input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
      )}
      <Field label={resolution === 'RECOUNT' ? 'Why count it again?' : resolution === 'ACCEPT_BOOK' ? 'Reason' : 'Justification'} className="wf-field-gap">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={
          resolution === 'RECOUNT' ? 'e.g. Large difference — check the second bin and the receiving bay'
            : resolution === 'ACCEPT_BOOK' ? 'e.g. Items found in receiving bay after count' : 'e.g. Damaged stock written off – incident report IR-114'} />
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
      <p className="recount-lead">The original Counter will not be able to perform the recount. Earlier count results are kept.</p>
      {maxed.length > 0 && <div className="wf-gap"><Notice tone="warning">{maxed.length} item(s) already used all {maxAttempts} attempts — resolve them instead.</Notice></div>}
      <div className="recount-items scroll-thin">
        {items.map((i) => <div key={i.id} className="recount-item"><span className="mono">{i.rackBin}</span><span className="recount-item-desc">{i.description}</span><Badge>{i.attempts} done</Badge></div>)}
      </div>
      <Field label="Reason" className="wf-field-gap"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Large variance on high-value item" /></Field>
    </Modal>
  );
}
