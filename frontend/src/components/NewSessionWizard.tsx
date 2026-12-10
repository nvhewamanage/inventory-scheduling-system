import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Building2, CalendarClock, Check, CheckCircle2, ClipboardList, Package, UserCheck, Warehouse, Zap } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtNum, toLocalInput } from '../lib/format';
import { Badge, Button, Field, Input, Loading, Modal, Notice, Textarea, useToast } from './ui';
import './NewSessionWizard.css';

// ------------------------------------------------------------------ shared: schedule + accountant
export interface ScheduleValue {
  mode: 'now' | 'schedule';
  start: string; // datetime-local
  end: string; // datetime-local ('' = none)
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

/** "9 hours", "2 days 4 hours" */
function duration(from: Date, to: Date) {
  const h = Math.round((to.getTime() - from.getTime()) / 3600_000);
  if (h <= 0) return '';
  const d = Math.floor(h / 24), r = h % 24;
  return [d && `${d} day${d === 1 ? '' : 's'}`, r && `${r} hour${r === 1 ? '' : 's'}`].filter(Boolean).join(' ');
}

const initialsOf = (name: string) => name.split(' ').map((p) => p[0]).slice(0, 2).join('');

/** Accountants with their branches and planned counts; with a window, whether each is free then. */
function useAccountants(locationId: number | null, window?: { start: Date; end: Date } | null) {
  return useQuery({
    queryKey: ['accountants', 'availability', locationId, window?.start.toISOString().slice(0, 16), window?.end.toISOString().slice(0, 16)],
    queryFn: () => api.get<any[]>(`/accountants/availability${qs({ locationId: locationId ?? '', from: window?.start.toISOString() ?? '', to: window?.end.toISOString() ?? '' })}`),
    enabled: !!locationId,
  });
}

/**
 * Choose the responsible accountant. Only the branch's accountants are offered: an accountant sees only the
 * branches they are linked to, so nobody else could follow the count.
 */
export function AccountantPicker({ locationId, branchLabel, value, onChange, window }: {
  locationId: number; branchLabel?: string; value: number | null; onChange: (id: number | null) => void; window?: { start: Date; end: Date } | null;
}) {
  const q = useAccountants(locationId, window);
  const all = q.data ?? [];
  const list = all.filter((a) => a.forBranch)
    .sort((a, b) => (window ? Number(b.available) - Number(a.available) : 0) || a.openSessions - b.openSessions);
  if (q.isLoading) return <Loading label="Finding the branch's accountants…" />;
  if (!list.length) {
    return <Notice tone="warning">No accountant works for {branchLabel ?? 'this branch'} yet. Ask the System Administrator to link one to the branch under Staff accounts.</Notice>;
  }
  return (
    <div>
      <div className="pick-grid">
        {list.map((a) => {
          const selected = value === a.id;
          return (
            <button key={a.id} type="button" onClick={() => onChange(selected ? null : a.id)} className={clsx('pick-card', selected && 'is-on')}>
              <span className="pick-card-initials">{selected ? <Check className="size-4" /> : initialsOf(a.fullName)}</span>
              <span className="pick-card-text is-grow">
                <span className="pick-card-title-row">
                  <span className="accountant-name">{a.fullName}</span>
                  {window && (a.available ? <Badge tone="good">Free then</Badge> : <Badge tone="warning">Busy then</Badge>)}
                </span>
                <span className="pick-card-meta">{a.openSessions ? `${a.openSessions} open stock count${a.openSessions === 1 ? '' : 's'}` : 'No open stock counts'}</span>
                {a.planned.length > 0 && (
                  <span className="accountant-plan">
                    {a.planned.slice(0, 3).map((p: any) => (
                      <span key={p.code} className="accountant-plan-row">
                        <span className="mono">{p.code}</span> · {p.locationCode} · {p.startAt ? fmtDateTime(p.startAt) : 'started'}{p.endAt ? ` – ${fmtDateTime(p.endAt)}` : ''}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Start (now or a date and time) and finish of the counting. */
export function SchedulePicker({ value, onChange, requireEnd }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void; requireEnd?: boolean }) {
  const set = (p: Partial<ScheduleValue>) => onChange({ ...value, ...p });
  const { start, end } = scheduleWindow(value);
  const invalid = value.end !== '' && end <= start;
  const length = value.end && !invalid ? duration(start, end) : '';
  return (
    <section>
      <h4 className="wizard-heading">When does counting start?</h4>
      <div className="pick-grid">
        {([
          ['now', <Zap key="z" className="size-4" />, 'Start immediately', 'Counting can begin as soon as the accountant divides the list'],
          ['schedule', <CalendarClock key="c" className="size-4" />, 'Pick a start date and time', 'Counters see their part only from this time'],
        ] as const).map(([m, icon, t, d]) => (
          <button key={m} type="button" onClick={() => set({ mode: m })} className={clsx('pick-card', value.mode === m && 'is-on')}>
            <span className="pick-card-icon">{icon}</span>
            <span><span className="pick-card-title">{t}</span><span className="pick-card-meta">{d}</span></span>
          </button>
        ))}
      </div>
      <div className="field-pair is-spaced">
        {value.mode === 'schedule' && (
          <Field label="Start date & time"><Input type="datetime-local" value={value.start} onChange={(e) => set({ start: e.target.value })} /></Field>
        )}
        <Field label={requireEnd ? 'Finish date & time' : 'Planned finish (optional)'} error={invalid ? 'Must be after the start' : undefined}
          hint={length ? `Counting window: ${length}` : undefined}>
          <Input type="datetime-local" value={value.end} onChange={(e) => set({ end: e.target.value })} />
        </Field>
      </div>
    </section>
  );
}

/** Edit-details form: schedule plus accountant (with availability for the chosen period). */
export function ScheduleAndAccountant({ value, onChange, locationId }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void; locationId: number }) {
  const { start, end } = scheduleWindow(value);
  const invalid = value.end !== '' && end <= start;
  return (
    <div className="wizard-sections">
      <SchedulePicker value={value} onChange={onChange} />
      <section>
        <div className="wizard-heading-row">
          <h4 className="wizard-heading">Responsible accountant</h4>
          {!invalid && <span className="wizard-caption">Free or busy for {fmtDateTime(start)} – {fmtDateTime(end)}</span>}
        </div>
        <AccountantPicker locationId={locationId} value={value.accountantId} onChange={(id) => onChange({ ...value, accountantId: id })} window={invalid ? null : { start, end }} />
        <p className="wizard-note">The accountant is notified.</p>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ wizard
const STEPS = [
  { key: 'branch', label: 'Branch', icon: Building2 },
  { key: 'accountant', label: 'Accountant', icon: UserCheck },
  { key: 'stores', label: 'Stores', icon: Warehouse },
  { key: 'time', label: 'Start & finish', icon: CalendarClock },
  { key: 'review', label: 'Review & send', icon: ClipboardList },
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

  useEffect(() => {
    if (!open) return;
    setStep(0); setLocationId(null); setStoreIds([]); setName(''); setNameTouched(false); setNotes('');
    setSchedule(defaultSchedule());
  }, [open]);

  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations'), enabled: open });
  const stores = useQuery({ queryKey: ['stores', String(locationId ?? '')], queryFn: () => api.get<any[]>(`/stores?locationId=${locationId}`), enabled: open && !!locationId });
  const location = locations.data?.find((l) => l.id === locationId);
  const chosenStores = (stores.data ?? []).filter((s) => storeIds.includes(s.id));
  const chosenRecords = chosenStores.reduce((n, s) => n + Number(s.recordCount ?? 0), 0);
  const chosenValue = chosenStores.reduce((n, s) => n + Number(s.bookValue ?? 0), 0);

  const { start, end, hasEnd } = scheduleWindow(schedule);
  const windowValid = hasEnd && end > start && (schedule.mode === 'now' || !!schedule.start);

  // suggested name until the user types their own
  useEffect(() => {
    if (nameTouched) return;
    if (!chosenStores.length) { setName(''); return; }
    const when = start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    setName(`${chosenStores.map((s) => s.name).join(' & ')} count – ${when}`);
  }, [storeIds, stores.data, schedule.mode, schedule.start, nameTouched]); // eslint-disable-line react-hooks/exhaustive-deps

  const accountants = useAccountants(open ? locationId : null);
  const accountantName = accountants.data?.find((a) => a.id === schedule.accountantId)?.fullName;
  // the chosen accountant's other counts in the chosen period
  const inWindow = useAccountants(open && step >= 3 && windowValid ? locationId : null, windowValid ? { start, end } : null);
  const accountant = inWindow.data?.find((a) => a.id === schedule.accountantId);

  const create = useMutation({
    mutationFn: () => api.post<{ sessionId: number; sessionCode: string; added: number; skipped: number }>('/sessions', {
      name: name.trim(),
      locationId,
      storeIds,
      notes: notes.trim() || undefined,
      scheduledStartAt: start.toISOString(),
      plannedEndAt: end.toISOString(),
      accountantId: schedule.accountantId,
      includeAllMaterials: true,
    }),
    onSuccess: (r) => {
      toast.ok(`${r.sessionCode} sent to ${accountantName ?? 'the accountant'}`,
        `${r.added.toLocaleString()} materials${r.skipped ? ` · ${r.skipped} skipped (already in another open count)` : ''}. The accountant divides them among Counters.`);
      qc.invalidateQueries({ queryKey: ['sessions'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['accountants'] });
      onClose();
      nav(`/sessions/${r.sessionId}`);
    },
    onError: (e) => toast.err(e, 'Could not create the stock count'),
  });

  const canNext = [
    !!locationId,
    !!schedule.accountantId,
    storeIds.length > 0 && name.trim().length >= 3,
    windowValid,
    true,
  ][step];
  const hint = [
    !locationId && 'choose the branch',
    !schedule.accountantId && 'choose the accountant',
    (!storeIds.length && 'choose at least one store') || (name.trim().length < 3 && 'name the stock count'),
    !windowValid && 'set a finish after the start',
  ][step];
  const last = STEPS.length - 1;
  const chooseBranch = (id: number) => {
    if (id === locationId) return;
    setLocationId(id); setStoreIds([]); setSchedule((s) => ({ ...s, accountantId: null }));
  };

  return (
    <Modal open={open} onClose={onClose} size="xl" title="New stock count"
      description="Choose the branch, its accountant and the stores — each store's whole material list is sent — then set when counting starts and finishes."
      footer={<>
        <span className="modal-footer-count">Step {step + 1} of {STEPS.length}{hint ? ` · ${hint} to continue` : ''}</span>
        <Button variant="secondary" onClick={() => (step === 0 ? onClose() : setStep(step - 1))}>{step === 0 ? 'Cancel' : 'Back'}</Button>
        {step < last
          ? <Button onClick={() => setStep(step + 1)} disabled={!canNext}>Continue</Button>
          : <Button onClick={() => create.mutate()} loading={create.isPending}>Send to accountant</Button>}
      </>}>
      <ol className="wizard-steps">
        {STEPS.map((s, i) => (
          <li key={s.key}>
            <button type="button" disabled={i > step} onClick={() => setStep(i)} className={clsx('wizard-step', i === step ? 'is-current' : i < step && 'is-done')}>
              <span className="wizard-step-number">{i < step ? <Check className="size-3.5" /> : i + 1}</span>
              {s.label}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section>
          <h4 className="wizard-heading">Which branch, plant or depot is counted?</h4>
          {locations.isLoading ? <Loading /> : (
            <div className="pick-grid is-wide">
              {locations.data?.filter((l) => l.status !== 'INACTIVE').map((l) => (
                <button key={l.id} type="button" onClick={() => chooseBranch(l.id)} className={clsx('pick-card is-stacked', locationId === l.id && 'is-on')}>
                  <div className="location-head"><span className="mono font-semibold">{l.code}</span><Badge tone={l.type === 'DEPOT' ? 'violet' : 'info'}>{l.type.toLowerCase()}</Badge></div>
                  <div className="location-name">{l.name}</div>
                  <div className="location-meta">{l.storeCount} stores · {fmtNum(l.recordCount)} materials{l.openSessions ? ` · ${l.openSessions} open` : ''}</div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {step === 1 && locationId && (
        <section>
          <div className="wizard-heading-row">
            <h4 className="wizard-heading">Accountant responsible for this count</h4>
            {location && <span className="wizard-caption">Accountants of {location.code} · {location.name}</span>}
          </div>
          <AccountantPicker locationId={locationId} branchLabel={location?.code} value={schedule.accountantId} onChange={(id) => setSchedule((s) => ({ ...s, accountantId: id }))} />
          <p className="wizard-note">Their open and planned counts are listed so you can pick someone with time. The accountant is notified and divides the list among Counters.</p>
        </section>
      )}

      {step === 2 && (
        <div className="wizard-sections">
          <section>
            <div className="wizard-heading-row">
              <h4 className="wizard-heading">Stores to count</h4>
              <span className="wizard-caption">The whole material list of each selected store is included</span>
            </div>
            {stores.isLoading ? <Loading /> : !stores.data?.length ? <Notice tone="warning">This branch has no stores yet. Add them under Branches & stores.</Notice> : (
              <div className="pick-grid is-wide">
                {stores.data.map((s) => {
                  const on = storeIds.includes(s.id);
                  const empty = !Number(s.recordCount);
                  return (
                    <button key={s.id} type="button" disabled={s.status !== 'ACTIVE' || empty}
                      onClick={() => setStoreIds((x) => (on ? x.filter((i) => i !== s.id) : [...x, s.id]))}
                      className={clsx('pick-card', on && 'is-on')}>
                      <span className="pick-card-check">{on && <Check className="size-3.5" />}</span>
                      <span className="pick-card-text">
                        <span className="pick-card-title-row"><Warehouse className="store-icon" /><span className="mono font-semibold">{s.sloc}</span><span className="store-name">{s.name}</span></span>
                        <span className="store-meta">{empty ? 'No material list uploaded yet' : `${fmtNum(s.recordCount)} materials · ${fmtMoney(s.bookValue, true)}`}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {chosenStores.length > 0 && (
              <div className="store-total">
                <Package className="store-total-icon" />
                <span><b>{fmtNum(chosenRecords)}</b> materials in {chosenStores.length} store{chosenStores.length === 1 ? '' : 's'} · {fmtMoney(chosenValue, true)} book value</span>
              </div>
            )}
          </section>
          <section className="field-pair is-md">
            <Field label="Stock count name"><Input value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder="e.g. Year-end count – Hardware Store" /></Field>
            <Field label="Instructions for the team (optional)"><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </section>
        </div>
      )}

      {step === 3 && (
        <div className="wizard-sections">
          <SchedulePicker value={schedule} onChange={setSchedule} requireEnd />
          {windowValid && accountant && !accountant.available && (
            <Notice tone="warning">
              {accountant.fullName} already has {accountant.conflicts.map((c: any) => c.code).join(', ')} in this period. You can continue, or go back and choose another accountant.
            </Notice>
          )}
          {windowValid && accountant?.available && <Notice tone="good">{accountant.fullName} has no other stock count in this period.</Notice>}
        </div>
      )}

      {step === 4 && (
        <div className="wizard-review">
          <Summary title="Branch & accountant" icon={<Building2 className="size-4" />} onEdit={() => setStep(0)} rows={[
            ['Branch', location ? `${location.code} · ${location.name}` : '—'],
            ['Accountant', accountantName ?? '—'],
          ]} />
          <Summary title="Start & finish" icon={<CalendarClock className="size-4" />} onEdit={() => setStep(3)} rows={[
            ['Starts', schedule.mode === 'now' ? 'Immediately' : fmtDateTime(start)],
            ['Finishes', fmtDateTime(end)],
            ['Counting window', duration(start, end) || '—'],
          ]} />
          <Summary title="Stores & materials" icon={<Package className="size-4" />} onEdit={() => setStep(2)} rows={[
            ['Name', name],
            ['Stores', chosenStores.map((s) => `${s.sloc} (${s.name})`).join(', ')],
            ['Materials', `Whole list · ${fmtNum(chosenRecords)} materials · ${fmtMoney(chosenValue)}`],
            ...(notes.trim() ? [['Instructions', notes.trim()] as [string, string]] : []),
          ]} />
          <div className="wizard-ready">
            <CheckCircle2 className="wizard-ready-icon" />
            <div>The lists are reserved for this stock count and sent to {accountantName ?? 'the accountant'}, who is notified and divides them among Counters. Materials already in another open count are skipped.</div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Summary({ title, icon, rows, onEdit }: { title: string; icon: ReactNode; rows: [string, string][]; onEdit: () => void }) {
  return (
    <div className="tile summary">
      <div className="summary-head">
        <span className="summary-title">{icon}{title}</span>
        <button onClick={onEdit} className="summary-edit">Edit</button>
      </div>
      <dl className="summary-list">
        {rows.map(([k, v]) => (<div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
    </div>
  );
}
