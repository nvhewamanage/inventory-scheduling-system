import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, Building2, CalendarClock, Check, CheckCircle2, ClipboardList, Lock, Package, Warehouse, Zap } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtNum, toLocalInput } from '../lib/format';
import { Badge, Button, Field, Input, Loading, Modal, Notice, SearchInput, Textarea, useToast } from './ui';
import { rackOf } from './workflow';

// ------------------------------------------------------------------ shared: schedule + accountant
export interface ScheduleValue {
  mode: 'now' | 'schedule';
  start: string; // datetime-local
  end: string; // datetime-local, optional ('' = none)
  accountantId: number | null;
}

export function defaultSchedule(): ScheduleValue {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(8, 0, 0, 0);
  const end = new Date(start);
  end.setHours(17, 0, 0, 0);
  return { mode: 'schedule', start: toLocalInput(start), end: toLocalInput(end), accountantId: null };
}

/** Resolved window used for availability and saving. */
export function scheduleWindow(v: ScheduleValue) {
  const start = v.mode === 'now' ? new Date() : new Date(v.start);
  const end = v.end ? new Date(v.end) : new Date(start.getTime() + 24 * 3600_000);
  return { start, end, hasEnd: !!v.end };
}

export function ScheduleAndAccountant({ value, onChange }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void }) {
  const set = (p: Partial<ScheduleValue>) => onChange({ ...value, ...p });
  const { start, end } = scheduleWindow(value);
  const invalid = value.end !== '' && end <= start;
  const accountants = useQuery({
    queryKey: ['accountants', 'availability', start.toISOString().slice(0, 13), end.toISOString().slice(0, 13)],
    queryFn: () => api.get<any[]>(`/accountants/availability${qs({ from: start.toISOString(), to: end.toISOString() })}`),
    enabled: !invalid,
  });
  const list = [...(accountants.data ?? [])].sort((a, b) => Number(b.available) - Number(a.available) || a.openSessions - b.openSessions);
  return (
    <div className="space-y-6">
      <section>
        <h4 className="mb-2 text-sm font-semibold text-zinc-900">When does counting start?</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          {([
            ['now', <Zap key="z" className="size-4" />, 'Start immediately', 'Counting can begin as soon as assignments are created'],
            ['schedule', <CalendarClock key="c" className="size-4" />, 'Schedule for later', 'Pick the date and time counting begins'],
          ] as const).map(([m, icon, t, d]) => (
            <button key={m} type="button" onClick={() => set({ mode: m })}
              className={clsx('flex gap-3 rounded-xl border p-3.5 text-left transition', value.mode === m ? 'border-ink-900 bg-white ring-1 ring-ink-900' : 'border-line bg-white hover:border-zinc-300')}>
              <span className={clsx('mt-0.5', value.mode === m ? 'text-zinc-900' : 'text-zinc-400')}>{icon}</span>
              <span><span className="block text-sm font-medium">{t}</span><span className="text-[12.5px] text-zinc-500">{d}</span></span>
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {value.mode === 'schedule' && (
            <Field label="Start date & time"><Input type="datetime-local" value={value.start} onChange={(e) => set({ start: e.target.value })} /></Field>
          )}
          <Field label="Planned completion (optional)" error={invalid ? 'Must be after the start' : undefined}>
            <Input type="datetime-local" value={value.end} onChange={(e) => set({ end: e.target.value })} />
          </Field>
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h4 className="text-sm font-semibold text-zinc-900">Responsible accountant</h4>
          <span className="text-[12.5px] text-zinc-500">Availability for {fmtDateTime(start)} – {fmtDateTime(end)}</span>
        </div>
        {accountants.isLoading ? <Loading label="Checking availability…" /> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {list.map((a) => {
              const selected = value.accountantId === a.id;
              return (
                <button key={a.id} type="button" onClick={() => set({ accountantId: selected ? null : a.id })}
                  className={clsx('flex items-start gap-3 rounded-xl border bg-white p-3.5 text-left transition', selected ? 'border-ink-900 ring-1 ring-ink-900' : 'border-line hover:border-zinc-300')}>
                  <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold', selected ? 'bg-ink-900 text-white' : 'bg-zinc-100 text-zinc-600')}>
                    {selected ? <Check className="size-4" /> : a.fullName.split(' ').map((p: string) => p[0]).slice(0, 2).join('')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{a.fullName}</span>
                      {a.available ? <Badge tone="good">Available</Badge> : <Badge tone="warning">Busy</Badge>}
                    </span>
                    <span className="block text-[12.5px] text-zinc-500">
                      {a.available
                        ? `${a.openSessions} open session${a.openSessions === 1 ? '' : 's'}`
                        : `Overlaps ${a.conflicts.map((c: any) => c.code).join(', ')}`}
                    </span>
                  </span>
                </button>
              );
            })}
            {!list.length && <p className="text-sm text-zinc-500">No active accountants found.</p>}
          </div>
        )}
        {value.accountantId && list.find((a) => a.id === value.accountantId && !a.available) && (
          <div className="mt-3"><Notice tone="warning">This accountant is already responsible for another stock count in the same period.</Notice></div>
        )}
        <p className="mt-2 text-[12.5px] text-zinc-500">The accountant is notified and can be changed later.</p>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ wizard
const STEPS = [
  { key: 'scope', label: 'Branch & stores', icon: Building2 },
  { key: 'schedule', label: 'Schedule & accountant', icon: CalendarClock },
  { key: 'materials', label: 'Materials', icon: Package },
  { key: 'review', label: 'Review', icon: ClipboardList },
] as const;

export function NewSessionWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [locationId, setLocationId] = useState<number | null>(null);
  const [storeIds, setStoreIds] = useState<number[]>([]);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [schedule, setSchedule] = useState<ScheduleValue>(defaultSchedule);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!open) return;
    setStep(0); setLocationId(null); setStoreIds([]); setName(''); setNameTouched(false); setNotes('');
    setSchedule(defaultSchedule()); setSelected(new Set());
  }, [open]);

  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations'), enabled: open });
  const stores = useQuery({ queryKey: ['stores', String(locationId ?? '')], queryFn: () => api.get<any[]>(`/stores?locationId=${locationId}`), enabled: open && !!locationId });
  const location = locations.data?.find((l) => l.id === locationId);
  const chosenStores = (stores.data ?? []).filter((s) => storeIds.includes(s.id));

  // suggested name until the user types their own
  useEffect(() => {
    if (nameTouched) return;
    if (!chosenStores.length) { setName(''); return; }
    const when = scheduleWindow(schedule).start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    setName(`${chosenStores.map((s) => s.name).join(' & ')} count – ${when}`);
  }, [storeIds, stores.data, schedule.mode, schedule.start, nameTouched]); // eslint-disable-line react-hooks/exhaustive-deps

  const { start, end, hasEnd } = scheduleWindow(schedule);
  const scheduleValid = !(hasEnd && end <= start) && (schedule.mode === 'now' || !!schedule.start);

  const create = useMutation({
    mutationFn: async () => {
      const r = await api.post<{ sessionId: number; sessionCode: string }>('/sessions', {
        name: name.trim(),
        locationId,
        storeIds,
        notes: notes.trim() || undefined,
        scheduledStartAt: start.toISOString(),
        plannedEndAt: hasEnd ? end.toISOString() : null,
        accountantId: schedule.accountantId,
      });
      const add = await api.post<{ added: number; conflicts: any[] }>(`/sessions/${r.sessionId}/items`, { stockRecordIds: [...selected] });
      return { ...r, ...add };
    },
    onSuccess: (r) => {
      toast.ok(`${r.sessionCode} created`, `${r.added} materials added${r.conflicts.length ? ` · ${r.conflicts.length} skipped (already in another count)` : ''}.`);
      qc.invalidateQueries({ queryKey: ['sessions'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
      nav(`/sessions/${r.sessionId}?tab=assignments`);
    },
    onError: (e) => toast.err(e, 'Could not create the stock count'),
  });

  const canNext = [
    !!locationId && storeIds.length > 0 && name.trim().length >= 3,
    scheduleValid,
    selected.size > 0,
    true,
  ][step];

  const accountantName = useQuery({
    queryKey: ['accountants', 'availability', start.toISOString().slice(0, 13), end.toISOString().slice(0, 13)],
    queryFn: () => api.get<any[]>(`/accountants/availability${qs({ from: start.toISOString(), to: end.toISOString() })}`),
    enabled: open && step === 3,
  }).data?.find((a) => a.id === schedule.accountantId)?.fullName;

  return (
    <Modal open={open} onClose={onClose} size="xl" title="New stock count" description="Set up the session in four steps. Nothing is saved until you confirm on the last step."
      footer={<>
        <span className="mr-auto self-center text-[13px] text-zinc-500">Step {step + 1} of {STEPS.length}</span>
        <Button variant="secondary" onClick={() => (step === 0 ? onClose() : setStep(step - 1))}>{step === 0 ? 'Cancel' : 'Back'}</Button>
        {step < 3
          ? <Button onClick={() => setStep(step + 1)} disabled={!canNext}>Continue</Button>
          : <Button onClick={() => create.mutate()} loading={create.isPending}>Create stock count</Button>}
      </>}>
      <ol className="mb-6 grid grid-cols-2 gap-2 md:grid-cols-4">
        {STEPS.map((s, i) => {
          const done = i < step;
          return (
            <li key={s.key}>
              <button type="button" disabled={i > step} onClick={() => setStep(i)}
                className={clsx('flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13px] transition',
                  i === step ? 'border-ink-900 bg-white font-medium text-zinc-900' : done ? 'border-line bg-white text-zinc-700 hover:border-zinc-300' : 'border-line bg-zinc-50 text-zinc-400')}>
                <span className={clsx('grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold', done ? 'bg-emerald-600 text-white' : i === step ? 'bg-ink-900 text-white' : 'bg-zinc-200 text-zinc-500')}>
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      {step === 0 && (
        <div className="space-y-6">
          <section>
            <h4 className="mb-2 text-sm font-semibold text-zinc-900">Branch, plant or depot</h4>
            {locations.isLoading ? <Loading /> : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {locations.data?.filter((l) => l.status !== 'INACTIVE').map((l) => (
                  <button key={l.id} type="button" onClick={() => { if (l.id !== locationId) { setLocationId(l.id); setStoreIds([]); setSelected(new Set()); } }}
                    className={clsx('rounded-xl border bg-white p-3.5 text-left transition', locationId === l.id ? 'border-ink-900 ring-1 ring-ink-900' : 'border-line hover:border-zinc-300')}>
                    <div className="flex items-center justify-between gap-2"><span className="mono font-semibold">{l.code}</span><Badge tone={l.type === 'DEPOT' ? 'violet' : 'info'}>{l.type.toLowerCase()}</Badge></div>
                    <div className="mt-1 truncate text-sm text-zinc-700">{l.name}</div>
                    <div className="mt-1 text-[12px] text-zinc-500">{l.storeCount} stores · {fmtNum(l.recordCount)} records{l.openSessions ? ` · ${l.openSessions} open` : ''}</div>
                  </button>
                ))}
              </div>
            )}
          </section>
          {locationId && (
            <section>
              <h4 className="mb-2 text-sm font-semibold text-zinc-900">Stores to count</h4>
              {stores.isLoading ? <Loading /> : !stores.data?.length ? <Notice tone="warning">This location has no stores yet. Add them under Organization.</Notice> : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {stores.data.map((s) => {
                    const on = storeIds.includes(s.id);
                    return (
                      <button key={s.id} type="button" disabled={s.status !== 'ACTIVE'}
                        onClick={() => { setStoreIds((x) => (on ? x.filter((i) => i !== s.id) : [...x, s.id])); setSelected(new Set()); }}
                        className={clsx('flex items-start gap-3 rounded-xl border bg-white p-3.5 text-left transition disabled:opacity-50', on ? 'border-ink-900 ring-1 ring-ink-900' : 'border-line hover:border-zinc-300')}>
                        <span className={clsx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border', on ? 'border-ink-900 bg-ink-900 text-white' : 'border-zinc-300')}>{on && <Check className="size-3.5" />}</span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-2"><Warehouse className="size-4 text-zinc-400" /><span className="mono font-semibold">{s.sloc}</span><span className="truncate text-sm text-zinc-700">{s.name}</span></span>
                          <span className="mt-0.5 block text-[12px] text-zinc-500">{fmtNum(s.recordCount)} records · {fmtMoney(s.bookValue, true)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
          <section className="grid gap-3 md:grid-cols-2">
            <Field label="Session name"><Input value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder="e.g. Year-end count – Hardware Store" /></Field>
            <Field label="Instructions for the team (optional)"><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </section>
        </div>
      )}

      {step === 1 && <ScheduleAndAccountant value={schedule} onChange={setSchedule} />}

      {step === 2 && locationId && (
        <MaterialPicker locationId={locationId} storeIds={storeIds} selected={selected} onChange={setSelected} />
      )}

      {step === 3 && (
        <div className="grid gap-4 md:grid-cols-2">
          <Summary title="Branch & stores" icon={<Building2 className="size-4" />} onEdit={() => setStep(0)} rows={[
            ['Session', name],
            ['Location', location ? `${location.code} · ${location.name}` : '—'],
            ['Stores', chosenStores.map((s) => `${s.sloc} (${s.name})`).join(', ')],
            ...(notes.trim() ? [['Instructions', notes.trim()] as [string, string]] : []),
          ]} />
          <Summary title="Schedule & accountant" icon={<CalendarClock className="size-4" />} onEdit={() => setStep(1)} rows={[
            ['Starts', schedule.mode === 'now' ? 'Immediately' : fmtDateTime(start)],
            ['Planned completion', hasEnd ? fmtDateTime(end) : 'Not set'],
            ['Accountant', accountantName ?? (schedule.accountantId ? '…' : 'Not assigned yet')],
          ]} />
          <Summary title="Materials" icon={<Package className="size-4" />} onEdit={() => setStep(2)} rows={[
            ['Selected', `${selected.size.toLocaleString()} stock records`],
            ['Next step', 'Divide them into Counter assignments'],
          ]} />
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-[13px] text-emerald-900">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <div>Selected materials are reserved for this stock count and can't be added to another open count until it closes.{schedule.accountantId ? ' The accountant is notified.' : ''}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Summary({ title, icon, rows, onEdit }: { title: string; icon: ReactNode; rows: [string, string][]; onEdit: () => void }) {
  return (
    <div className="tile p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</span>
        <button onClick={onEdit} className="text-[13px] font-medium text-zinc-500 hover:text-zinc-900">Edit</button>
      </div>
      <dl className="grid grid-cols-[130px_1fr] gap-y-1.5 text-[13px]">
        {rows.map(([k, v]) => (<div key={k} className="contents"><dt className="text-zinc-500">{k}</dt><dd className="text-zinc-900">{v}</dd></div>))}
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ material picker (before the session exists)
function MaterialPicker({ locationId, storeIds, selected, onChange }: { locationId: number; storeIds: number[]; selected: Set<number>; onChange: (s: Set<number>) => void }) {
  const [q, setQ] = useState('');
  const [rack, setRack] = useState('');
  const records = useQuery({
    queryKey: ['wizard-records', locationId],
    queryFn: async () => {
      const all: any[] = [];
      for (let page = 1; page < 50; page++) {
        const r = await api.get<any>(`/stock-records${qs({ locationId, status: 'ACTIVE', page, pageSize: 2000 })}`);
        all.push(...r.rows);
        if (all.length >= r.total || !r.rows.length) break;
      }
      return all;
    },
  });
  const inStores = useMemo(() => (records.data ?? []).filter((r) => storeIds.includes(r.storeId)), [records.data, storeIds]);
  const racks = useMemo(() => {
    const seen: string[] = [];
    inStores.forEach((r) => { const k = `${r.sloc} · ${rackOf(r.rackBin)}`; if (!seen.includes(k)) seen.push(k); });
    return seen;
  }, [inStores]);
  const term = q.trim().toLowerCase();
  const visible = inStores.filter((r) => (!rack || `${r.sloc} · ${rackOf(r.rackBin)}` === rack) && (!term || r.matCode.toLowerCase().includes(term) || r.description.toLowerCase().includes(term)));
  const available = visible.filter((r) => !r.activeSessionId);
  const allAvailable = inStores.filter((r) => !r.activeSessionId);
  const locked = inStores.length - allAvailable.length;
  const [anchor, setAnchor] = useState<number | null>(null);
  const setMany = (ids: number[], on: boolean) => {
    const n = new Set(selected);
    ids.forEach((i) => (on ? n.add(i) : n.delete(i)));
    onChange(n);
  };
  /** Click toggles one row; Shift-click applies the clicked row's new state to the whole range. */
  const toggleRow = (id: number, shift: boolean) => {
    const order = available.map((r) => r.id);
    const on = !selected.has(id);
    if (shift && anchor !== null && order.includes(anchor)) {
      const a = order.indexOf(anchor), b = order.indexOf(id);
      setMany(order.slice(Math.min(a, b), Math.max(a, b) + 1), on);
    } else setMany([id], on);
    setAnchor(id);
  };

  if (records.isLoading) return <Loading label="Loading material list…" />;
  return (
    <div>
      <div className="mb-3 grid gap-3 sm:grid-cols-3">
        <div className="tile p-3"><div className="text-[12px] text-zinc-500">In selected stores</div><div className="text-xl font-semibold tabular-nums">{inStores.length.toLocaleString()}</div></div>
        <div className="tile p-3"><div className="text-[12px] text-zinc-500">Selected</div><div className="text-xl font-semibold text-brand-600 tabular-nums">{selected.size.toLocaleString()}</div></div>
        <div className="tile p-3"><div className="text-[12px] text-zinc-500">In another open count</div><div className="text-xl font-semibold tabular-nums">{locked.toLocaleString()}</div></div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="Search Mat Code or description" />
        <select className="input w-auto" value={rack} onChange={(e) => setRack(e.target.value)}>
          <option value="">All racks</option>
          {racks.map((r) => <option key={r} value={r}>Rack {r}</option>)}
        </select>
        <div className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => setMany(available.map((r) => r.id), true)} disabled={!available.length}>Select {rack || term ? 'shown' : 'all'} ({available.length.toLocaleString()})</Button>
        <Button variant="ghost" size="sm" onClick={() => setMany([...selected], false)} disabled={!selected.size}>Clear</Button>
      </div>
      <div className="max-h-[42vh] overflow-auto rounded-xl border border-line scroll-thin">
        <table className="tbl">
          <thead><tr><th className="w-8" /><th>Ser#</th><th>Rack & Bin</th><th>Mat Code</th><th>Description</th><th>Unit</th><th className="num">Book</th><th>SLoc</th><th /></tr></thead>
          <tbody>
            {visible.slice(0, 3000).map((r) => {
              const lockedRow = !!r.activeSessionId;
              const on = selected.has(r.id);
              return (
                <tr key={r.id} className={clsx(lockedRow ? 'opacity-50' : 'cursor-pointer select-none', on && 'selected')} onClick={(e) => !lockedRow && toggleRow(r.id, e.shiftKey)}>
                  <td><input type="checkbox" readOnly disabled={lockedRow} checked={on} className="size-4 accent-ink-900" /></td>
                  <td className="text-zinc-500 tabular-nums">{r.serNo}</td>
                  <td className="mono font-medium">{r.rackBin}</td>
                  <td className="mono">{r.matCode}</td>
                  <td className="max-w-[300px] truncate">{r.description}</td>
                  <td className="text-zinc-500">{r.unit}</td>
                  <td className="num">{fmtNum(r.bookBalance)}</td>
                  <td className="mono text-zinc-500">{r.sloc}</td>
                  <td>{lockedRow && <Badge tone="warning"><Lock className="mr-1 size-3" />{r.activeSessionCode}</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && <div className="bg-white py-10 text-center text-sm text-zinc-500">No materials match.</div>}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-zinc-500">
        {locked > 0 && <AlertTriangle className="size-3.5 text-amber-600" />}
        Listed in Rack & Bin order. Shift-click to select a range.{locked > 0 ? ` ${locked} record(s) are already in another open count and can't be selected.` : ''}
      </p>
    </div>
  );
}
