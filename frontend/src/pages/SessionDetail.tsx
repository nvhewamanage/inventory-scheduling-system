import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Ban, CalendarClock, CheckCheck, ClipboardPlus, Download, FileDown, Lock, PackagePlus, Pencil, Play, RotateCcw, Scale, Trash2, UserCheck, XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { StatusBar, StatusLegend } from '../components/charts';
import {
  Badge, Button, Card, ConfirmDialog, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Pager, Progress, SearchInput, Segmented, Select, Stat,
  StatusPill, Tabs, Textarea, useToast,
} from '../components/ui';
import { ScheduleAndAccountant, scheduleWindow, type ScheduleValue } from '../components/NewSessionWizard';
import { AssignmentBuilder, ItemHistoryModal, RecountModal, ResolveModal, useRangeSelection, useRefreshWorkflow } from '../components/workflow';
import { api, download, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, fmtSigned, pct, relTime, toLocalInput } from '../lib/format';

type Tab = 'overview' | 'materials' | 'assignments' | 'review' | 'recounts';

export default function SessionDetail() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const { data: s, isLoading, error } = useQuery({ queryKey: ['session', id], queryFn: () => api.get<any>(`/sessions/${id}`), refetchInterval: 20_000 });
  if (isLoading) return <Loading />;
  if (error || !s) return <ErrorBox error={error} />;
  const open = ['DRAFT', 'ACTIVE', 'REVIEW'].includes(s.status);
  const st = s.stats;
  const liveAssignments = s.assignments.filter((a: any) => ['ACTIVE', 'SCHEDULED', 'OVERDUE'].includes(a.status)).length;
  return (
    <>
      <PageHeader back="/sessions" eyebrow={<>{s.code} · {s.locationCode} {s.locationName}</>}
        title={<span className="flex flex-wrap items-center gap-3">{s.name} <StatusPill status={s.status} /></span>}
        description={<span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>Stores: {s.stores.map((x: any) => `${x.sloc} (${x.name})`).join(', ')}</span>
          <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5" />{s.scheduledStartAt ? <>{fmtDateTime(s.scheduledStartAt)}{s.plannedEndAt ? ` – ${fmtDateTime(s.plannedEndAt)}` : ''}</> : 'Not scheduled'}</span>
          <span className="inline-flex items-center gap-1.5"><UserCheck className="size-3.5" />{s.accountantName ?? 'No accountant assigned'}</span>
        </span>}
        actions={<SessionActions s={s} />} />
      {!open && <div className="mb-4"><Notice icon={<Lock className="size-4" />}>This session is {s.status.toLowerCase()} — {s.closedBy ? `by ${s.closedBy} ` : ''}{fmtDateTime(s.closedAt)}. All counts and history remain available; records are released for future counts.</Notice></div>}
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { key: 'overview', label: 'Overview' },
        { key: 'materials', label: 'Materials', count: st.total },
        { key: 'assignments', label: 'Assignments', count: liveAssignments },
        { key: 'review', label: 'Review', count: st.counted + st.discrepancy },
        { key: 'recounts', label: 'Recounts', count: s.pendingRecounts },
      ]} />
      {tab === 'overview' && <Overview s={s} />}
      {tab === 'materials' && <Materials s={s} open={open} />}
      {tab === 'assignments' && <AssignmentsTab s={s} open={open} />}
      {tab === 'review' && <Review s={s} open={open} />}
      {tab === 'recounts' && <Recounts s={s} open={open} />}
    </>
  );
}

function SessionActions({ s }: { s: any }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [dlg, setDlg] = useState<'close' | 'cancel' | 'edit' | null>(null);
  const open = ['DRAFT', 'ACTIVE', 'REVIEW'].includes(s.status);
  const close = useMutation({ mutationFn: () => api.post(`/sessions/${s.id}/close`), onSuccess: () => { toast.ok('Session closed'); refresh(); setDlg(null); }, onError: (e) => toast.err(e, 'Cannot close yet') });
  const cancel = useMutation({ mutationFn: (reason: string) => api.post(`/sessions/${s.id}/cancel`, { reason }), onSuccess: () => { toast.ok('Session cancelled'); refresh(); setDlg(null); }, onError: (e) => toast.err(e) });
  const dl = (q: string) => download(`/sessions/${s.id}/sheet${q}`).catch((e) => toast.err(e));
  return (
    <>
      <div className="flex rounded-lg shadow-xs">
        <Button variant="secondary" className="rounded-r-none" icon={<FileDown className="size-4" />} onClick={() => dl('?format=xlsx')}>Count sheet</Button>
        <Button variant="secondary" className="-ml-px rounded-none" onClick={() => dl('?format=pdf')}>PDF</Button>
        <Button variant="secondary" className="-ml-px rounded-l-none" title="Blank printable sheet for field use" onClick={() => dl('?format=pdf&blank=1')}>Blank</Button>
      </div>
      {open && can('session.manage') && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setDlg('edit')}>Edit details</Button>}
      {dlg === 'edit' && <EditSessionModal s={s} onClose={() => setDlg(null)} />}
      {open && can('session.close') && <>
        <Button variant="ghost" icon={<Ban className="size-4" />} onClick={() => setDlg('cancel')}>Cancel</Button>
        <Button icon={<CheckCheck className="size-4" />} onClick={() => setDlg('close')}>Close session</Button>
      </>}
      <ConfirmDialog open={dlg === 'close'} onClose={() => setDlg(null)} onConfirm={() => close.mutate()} loading={close.isPending} title="Close this session?" confirmLabel="Close session"
        description="Closing requires every item to be verified or adjusted and no assignment still in progress. Records are then released for future counts. History is kept." />
      <ConfirmDialog open={dlg === 'cancel'} onClose={() => setDlg(null)} onConfirm={(r) => cancel.mutate(r)} loading={cancel.isPending} danger requireReason title="Cancel this session?" confirmLabel="Cancel session"
        description="Active and scheduled assignments are cancelled and materials are released. Counts already submitted remain in the history." />
    </>
  );
}

// ------------------------------------------------------------------ Overview
function Overview({ s }: { s: any }) {
  const st = s.stats;
  const done = st.verified + st.adjusted;
  const seg = { total: st.total, done, awaiting: st.counted, discrepancies: st.discrepancy + st.pendingApproval, recounts: st.recount, assigned: st.assigned, unassigned: st.unassigned };
  const steps = [
    { label: 'Materials selected', ok: st.total > 0, detail: `${st.total.toLocaleString()} items` },
    { label: 'Assigned to Counters', ok: st.total > 0 && st.unassigned === 0, detail: `${(st.total - st.unassigned).toLocaleString()} of ${st.total.toLocaleString()}` },
    { label: 'Counted', ok: st.total > 0 && st.unassigned + st.assigned === 0, detail: `${(st.total - st.unassigned - st.assigned).toLocaleString()} items` },
    { label: 'Verified / resolved', ok: st.total > 0 && done === st.total, detail: `${done.toLocaleString()} items` },
    { label: 'Closed', ok: s.status === 'CLOSED', detail: s.closedAt ? fmtDateTime(s.closedAt) : '—' },
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Finalised" value={`${pct(done, st.total)}%`} sub={`${done} verified or adjusted`} tone="good" />
        <Stat label="Awaiting verification" value={st.counted} sub="Matched the book balance" tone={st.counted ? 'warning' : 'default'} />
        <Stat label="Open discrepancies" value={s.openDiscrepancies.count} sub={`${fmtMoney(s.openDiscrepancies.netValue)} net`} tone={s.openDiscrepancies.count ? 'critical' : 'good'} />
        <Stat label="Book value in scope" value={fmtMoney(st.bookValue, true)} sub={`${s.pendingApprovals} adjustment(s) awaiting approval`} />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Item status" subtitle="Hover the bar for exact numbers" className="xl:col-span-2">
          <StatusBar data={seg} height={16} />
          <div className="mt-3"><StatusLegend /></div>
          <div className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[['Unassigned', st.unassigned], ['Being counted', st.assigned], ['Recount', st.recount], ['Pending approval', st.pendingApproval]].map(([l, v]) => (
              <div key={l as string} className="rounded-lg bg-zinc-50 px-3 py-2"><div className="text-xs text-zinc-500">{l}</div><div className="font-semibold tabular-nums">{(v as number).toLocaleString()}</div></div>
            ))}
          </div>
          {s.notes && <div className="mt-5 rounded-lg border border-line p-3 text-sm whitespace-pre-line text-zinc-700"><div className="mb-1 text-xs font-semibold text-zinc-500 uppercase">Notes</div>{s.notes}</div>}
        </Card>
        <Card title="Workflow">
          <ol className="space-y-4">
            {steps.map((x, i) => (
              <li key={x.label} className="flex gap-3">
                <span className={clsx('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold', x.ok ? 'bg-emerald-600 text-white' : 'bg-zinc-100 text-zinc-500')}>{x.ok ? '✓' : i + 1}</span>
                <div><div className="text-sm font-medium">{x.label}</div><div className="text-xs text-zinc-500">{x.detail}</div></div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Materials
function Materials({ s, open }: { s: any; open: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [storeId, setStoreId] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [history, setHistory] = useState<number | null>(null);
  useEffect(() => setPage(1), [status, storeId, q]);
  const { data, isLoading } = useQuery({ queryKey: ['session-items', s.id, page, status, storeId, q], queryFn: () => api.get<any>(`/sessions/${s.id}/items${qs({ page, pageSize: 200, status, storeId, q })}`) });
  const rows: any[] = data?.rows ?? [];
  const { sel, toggle, clear, setMany } = useRangeSelection(useMemo(() => rows.map((r) => r.id), [rows]));
  const removable = rows.filter((r) => sel.has(r.id) && r.status === 'UNASSIGNED');
  const remove = useMutation({
    mutationFn: () => api.post(`/sessions/${s.id}/items/remove`, { sessionItemIds: removable.map((r) => r.id) }),
    onSuccess: (r: any) => { toast.ok(`Removed ${r.removed} item(s)`); clear(); refresh(); },
    onError: (e) => toast.err(e),
  });
  const manage = open && can('session.manage');

  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['UNASSIGNED', 'ASSIGNED', 'COUNTED', 'DISCREPANCY', 'RECOUNT', 'PENDING_APPROVAL', 'VERIFIED', 'ADJUSTED'].map((x) => <option key={x} value={x}>{x.replace('_', ' ').toLowerCase()}</option>)}
        </Select>
        {s.stores.length > 1 && <Select className="w-auto" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All stores</option>{s.stores.map((x: any) => <option key={x.id} value={x.id}>{x.sloc}</option>)}</Select>}
        <SearchInput className="w-60" value={q} onChange={setQ} placeholder="Mat code or description" />
        <div className="flex-1" />
        {manage && removable.length > 0 && <Button variant="secondary" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate()}>Remove {removable.length}</Button>}
        {manage && <Button icon={<PackagePlus className="size-4" />} onClick={() => setAdding(true)}>Add materials</Button>}
      </div>
      {isLoading ? <Loading /> : !rows.length ? (
        <Empty icon={<PackagePlus className="size-5" />} title={s.stats.total ? 'No items match the filters' : 'No materials yet'} action={manage && !s.stats.total && <Button onClick={() => setAdding(true)}>Add materials</Button>}>
          {!s.stats.total && 'Pick materials from the session stores. They keep their source Rack & Bin order.'}
        </Empty>
      ) : (
        <div className="max-h-[65vh] overflow-auto scroll-thin">
          <table className="tbl">
            <thead><tr>
              {manage && <th className="w-8"><input type="checkbox" className="size-4 accent-brand-600" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setMany(rows.map((r) => r.id), e.target.checked)} /></th>}
              <th>Ser#</th><th>Mat Code</th><th>Description</th><th>Unit</th><th>SLoc</th><th>Rack & Bin</th><th className="num">Book</th><th className="num">1st</th><th className="num">2nd</th><th className="num">Short</th><th>Assigned</th><th>Status</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const last = r.count3 ?? r.count2 ?? r.count1;
                const short = last === null ? null : Number(r.bookQty) - Number(last);
                return (
                  <tr key={r.id} className={clsx(sel.has(r.id) && 'selected')}>
                    {manage && <td><input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(r.id)} onClick={(e) => toggle(r.id, e.shiftKey)} readOnly /></td>}
                    <td className="text-zinc-500 tabular-nums">{r.serNo}</td>
                    <td className="mono">{r.matCode}</td>
                    <td className="max-w-[280px]"><button className="truncate text-left hover:text-brand-700" onClick={() => setHistory(r.id)}>{r.description}</button></td>
                    <td className="text-zinc-500">{r.unit}</td>
                    <td className="mono text-zinc-500">{r.sloc}</td>
                    <td className="mono font-medium">{r.rackBin}</td>
                    <td className="num">{fmtNum(r.bookQty)}</td>
                    <td className="num">{fmtNum(r.count1)}</td>
                    <td className="num">{fmtNum(r.count3 ?? r.count2)}</td>
                    <td className={clsx('num font-medium', short ? 'text-red-700' : short === 0 ? 'text-emerald-700' : '')}>{short === null ? '—' : fmtNum(short)}</td>
                    <td className="mono text-xs text-zinc-500">{r.assignedTo ?? '—'}</td>
                    <td><StatusPill status={r.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-line"><Pager page={page} pageSize={200} total={data?.total ?? 0} onPage={setPage} /></div>
      <AddMaterialsModal open={adding} onClose={() => setAdding(false)} s={s} />
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
    </Card>
  );
}

function AddMaterialsModal({ open, onClose, s }: { open: boolean; onClose: () => void; s: any }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [storeId, setStoreId] = useState<string>('');
  const [rack, setRack] = useState('');
  const [q, setQ] = useState('');
  const [result, setResult] = useState<any>(null);
  useEffect(() => { if (open) { setStoreId(String(s.stores[0]?.id ?? '')); setRack(''); setQ(''); setResult(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const racks = useQuery({ queryKey: ['racks', storeId], queryFn: () => api.get<any[]>(`/stock-records/racks?storeId=${storeId}`), enabled: open && !!storeId });
  const cands = useQuery({
    queryKey: ['candidates', s.id, storeId, rack, q],
    queryFn: () => api.get<any>(`/sessions/${s.id}/candidates${qs({ storeId, rack, q, pageSize: 5000 })}`),
    enabled: open && !!storeId,
  });
  const rows: any[] = cands.data?.rows ?? [];
  const avail = rows.filter((r) => !r.lockedSessionId);
  const { sel, toggle, setMany, clear } = useRangeSelection(useMemo(() => avail.map((r) => r.id), [avail]));
  useEffect(() => clear(), [storeId, rack, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = useMutation({
    mutationFn: (ids: number[]) => api.post(`/sessions/${s.id}/items`, { stockRecordIds: ids }),
    onSuccess: (r: any) => { setResult(r); clear(); refresh(); cands.refetch(); toast.ok(`Added ${r.added} material(s)`); },
    onError: (e) => toast.err(e),
  });
  return (
    <Modal open={open} onClose={onClose} size="xl" title="Add materials to session" description="Records stay in their source order. Items already in another open stocktake cannot be added."
      footer={<>
        <span className="mr-auto self-center text-[13px] text-zinc-500">{sel.size} selected · {avail.length} available in view</span>
        <Button variant="secondary" onClick={() => add.mutate(avail.map((r) => r.id))} disabled={!avail.length} loading={add.isPending && !sel.size}>Add all {avail.length} shown</Button>
        <Button onClick={() => add.mutate([...sel])} disabled={!sel.size} loading={add.isPending && sel.size > 0}>Add {sel.size} selected</Button>
      </>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-auto" value={storeId} onChange={(e) => { setStoreId(e.target.value); setRack(''); }}>
          {s.stores.map((x: any) => <option key={x.id} value={x.id}>{x.sloc} · {x.name}</option>)}
        </Select>
        <SearchInput className="w-60" value={q} onChange={setQ} placeholder="Mat code or description" />
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button onClick={() => setRack('')} className={clsx('rounded-md px-2 py-1 text-xs font-medium', !rack ? 'bg-ink-900 text-white' : 'bg-zinc-100 text-zinc-600')}>All racks</button>
        {racks.data?.map((r) => (
          <button key={r.rack} onClick={() => setRack(`${r.rack}-`)} className={clsx('rounded-md px-2 py-1 text-xs font-medium', rack === `${r.rack}-` ? 'bg-ink-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200')}>
            Rack {r.rack} <span className="opacity-60">({r.items})</span>
          </button>
        ))}
      </div>
      {result && (result.conflicts.length > 0 ? (
        <div className="mb-3"><Notice tone="warning">{result.added} added. <b>{result.conflicts.length}</b> skipped because they are already in another open stocktake: {result.conflicts.slice(0, 5).map((c: any) => `${c.matCode} (${c.session})`).join(', ')}{result.conflicts.length > 5 ? '…' : ''}</Notice></div>
      ) : <div className="mb-3"><Notice tone="good">{result.added} material(s) added.</Notice></div>)}
      {cands.isLoading ? <Loading /> : (
        <div className="max-h-[50vh] overflow-auto rounded-lg border border-line scroll-thin">
          <table className="tbl">
            <thead><tr>
              <th className="w-8"><input type="checkbox" className="size-4 accent-brand-600" checked={avail.length > 0 && avail.every((r) => sel.has(r.id))} onChange={(e) => setMany(avail.map((r) => r.id), e.target.checked)} /></th>
              <th>Ser#</th><th>Rack & Bin</th><th>Mat Code</th><th>Description</th><th>Unit</th><th className="num">Book</th><th>Availability</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const inThis = r.lockedSessionId === s.id;
                const locked = !!r.lockedSessionId;
                return (
                  <tr key={r.id} className={clsx(locked ? 'opacity-55' : 'cursor-pointer', sel.has(r.id) && 'selected')} onClick={(e) => !locked && toggle(r.id, e.shiftKey)}>
                    <td><input type="checkbox" className="size-4 accent-brand-600" disabled={locked} checked={sel.has(r.id)} readOnly /></td>
                    <td className="text-zinc-500 tabular-nums">{r.serNo}</td>
                    <td className="mono font-medium">{r.rackBin}</td>
                    <td className="mono">{r.matCode}</td>
                    <td className="max-w-[300px] truncate">{r.description}</td>
                    <td className="text-zinc-500">{r.unit}</td>
                    <td className="num">{fmtNum(r.bookBalance)}</td>
                    <td>{inThis ? <Badge tone="good">In this session</Badge> : locked ? <Badge tone="warning"><Lock className="mr-1 size-3" />{r.lockedSessionCode}</Badge> : <span className="text-xs text-zinc-400">Available</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ Assignments
function AssignmentsTab({ s, open }: { s: any; open: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [builder, setBuilder] = useState<'FIRST' | 'RECOUNT' | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [cancel, setCancel] = useState<any>(null);
  const manage = open && can('assignment.manage');
  const activate = useMutation({ mutationFn: (id: number) => api.post(`/assignments/${id}/activate`), onSuccess: () => { toast.ok('Assignment activated'); refresh(); }, onError: (e) => toast.err(e) });
  const doCancel = useMutation({ mutationFn: ({ id, reason }: { id: number; reason: string }) => api.post(`/assignments/${id}/cancel`, { reason }), onSuccess: () => { toast.ok('Assignment cancelled', 'Its uncounted materials are available again.'); refresh(); setCancel(null); }, onError: (e) => toast.err(e) });
  return (
    <>
      {manage && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Notice>
            <b>{s.stats.unassigned.toLocaleString()}</b> material(s) are not yet assigned to a Counter.
          </Notice>
          <div className="flex-1" />
          {s.pendingRecounts > 0 && can('recount.manage') && <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setBuilder('RECOUNT')}>Assign recount ({s.pendingRecounts})</Button>}
          <Button icon={<ClipboardPlus className="size-4" />} onClick={() => setBuilder('FIRST')} disabled={!s.stats.unassigned}>New assignment</Button>
        </div>
      )}
      <Card padded={false}>
        {!s.assignments.length ? <Empty icon={<ClipboardPlus className="size-5" />} title="No assignments yet">Create an assignment for each Counter, with a start time and a deadline.</Empty> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Assignment</th><th>Counter</th><th>Rack & Bin range</th><th className="w-[16%]">Progress</th><th>Window</th><th>Status</th><th /></tr></thead>
              <tbody>
                {s.assignments.map((a: any) => (
                  <tr key={a.id}>
                    <td><div className="mono font-semibold">{a.code}</div><div className="text-xs text-zinc-500">{a.type === 'RECOUNT' ? <Badge tone="warning">Recount</Badge> : a.title || '1st count'}</div></td>
                    <td><div className="mono">{a.counterUsername}</div><div className="text-xs text-zinc-500">{a.counterName}</div></td>
                    <td className="mono text-xs">{a.rackFrom}{a.rackTo !== a.rackFrom ? ` → ${a.rackTo}` : ''}</td>
                    <td>
                      <Progress value={a.status === 'SUBMITTED' ? a.items : a.drafted} max={a.items} tone={a.status === 'SUBMITTED' ? 'good' : 'brand'} />
                      <div className="mt-1 text-xs text-zinc-500 tabular-nums">{a.status === 'SUBMITTED' ? a.items : a.drafted} / {a.items}</div>
                    </td>
                    <td className="text-[13px]">
                      <div>{fmtDateTime(a.startAt)} →</div>
                      <div className={clsx(a.status === 'OVERDUE' && 'font-medium text-red-700')}>{fmtDateTime(a.deadlineAt)} <span className="text-xs text-zinc-400">({relTime(a.deadlineAt)})</span></div>
                    </td>
                    <td><StatusPill status={a.status} />{a.submittedAt && <div className="mt-1 text-xs text-zinc-500">{fmtDateTime(a.submittedAt)}</div>}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" title="Download assignment sheet" icon={<Download className="size-4" />} onClick={() => download(`/sessions/${s.id}/sheet?format=pdf&blank=1&assignmentId=${a.id}`).catch((e) => toast.err(e))} />
                        {manage && a.status === 'SCHEDULED' && <Button size="sm" variant="ghost" title="Start now" icon={<Play className="size-4" />} onClick={() => activate.mutate(a.id)} />}
                        {manage && ['SCHEDULED', 'ACTIVE', 'OVERDUE'].includes(a.status) && <>
                          <Button size="sm" variant="ghost" title={a.status === 'SCHEDULED' ? 'Edit schedule' : 'Extend deadline'} icon={<Pencil className="size-4" />} onClick={() => setEdit(a)} />
                          <Button size="sm" variant="ghost" title="Cancel" icon={<XCircle className="size-4 text-red-600" />} onClick={() => setCancel(a)} />
                        </>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {builder && <AssignmentBuilder open onClose={() => setBuilder(null)} sessionId={s.id} type={builder} />}
      <EditAssignmentModal a={edit} onClose={() => setEdit(null)} />
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title={`Cancel ${cancel?.code}?`} danger requireReason confirmLabel="Cancel assignment"
        description="Materials not yet submitted go back to the unassigned list (or back to pending recount). The Counter is notified."
        loading={doCancel.isPending} onConfirm={(reason) => doCancel.mutate({ id: cancel.id, reason })} />
    </>
  );
}

function EditAssignmentModal({ a, onClose }: { a: any; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [startAt, setStartAt] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [counterId, setCounterId] = useState('');
  const counters = useQuery({ queryKey: ['counters', 'active'], queryFn: () => api.get<any[]>('/counters?active=1'), enabled: !!a });
  useEffect(() => {
    if (a) { setStartAt(toLocalInput(new Date(a.startAt))); setDeadlineAt(toLocalInput(new Date(Math.max(new Date(a.deadlineAt).getTime(), Date.now() + 2 * 3600_000)))); setCounterId(String(a.counterId)); }
  }, [a]);
  const scheduled = a?.status === 'SCHEDULED';
  const m = useMutation({
    mutationFn: () => api.put(`/assignments/${a.id}`, scheduled
      ? { startAt: new Date(startAt).toISOString(), deadlineAt: new Date(deadlineAt).toISOString(), counterId: Number(counterId) }
      : { deadlineAt: new Date(deadlineAt).toISOString() }),
    onSuccess: () => { toast.ok('Assignment updated', 'The Counter has been notified.'); refresh(); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!a) return null;
  return (
    <Modal open onClose={onClose} size="sm" title={scheduled ? `Edit ${a.code}` : `Extend deadline · ${a.code}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending}>Save</Button></>}>
      <div className="space-y-3">
        {scheduled && <>
          <Field label="Counter"><Select value={counterId} onChange={(e) => setCounterId(e.target.value)}>{counters.data?.map((c) => <option key={c.id} value={c.id}>{c.username} — {c.fullName}</option>)}</Select></Field>
          <Field label="Activates at"><Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>
        </>}
        <Field label="Deadline" hint={a.status === 'OVERDUE' ? 'A new future deadline re-opens the assignment for the Counter.' : undefined}><Input type="datetime-local" value={deadlineAt} onChange={(e) => setDeadlineAt(e.target.value)} /></Field>
        <p className="text-xs text-zinc-500"><CalendarClock className="mr-1 inline size-3.5" />Every change is recorded in the audit trail.</p>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Review
const REVIEW_FILTERS = [
  ['COUNTED', 'Awaiting verification'], ['DISCREPANCY', 'Discrepancies'], ['PENDING_APPROVAL', 'Pending approval'], ['RECOUNT', 'Recount'], ['VERIFIED,ADJUSTED', 'Finalised'],
] as const;

export function Review({ s, open }: { s: any; open: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [status, setStatus] = useState<string>(s.stats.counted ? 'COUNTED' : 'DISCREPANCY');
  const [history, setHistory] = useState<number | null>(null);
  const [resolve, setResolve] = useState<any>(null);
  const [recount, setRecount] = useState<any[] | null>(null);
  const cfg = useQuery({ queryKey: ['config'], queryFn: () => api.get<any[]>('/config') });
  const maxAttempts = Number(cfg.data?.find((c) => c.key === 'max_count_attempts')?.value ?? 3);
  const { data, isLoading } = useQuery({ queryKey: ['session-items', s.id, 'review', status], queryFn: () => api.get<any>(`/sessions/${s.id}/items?status=${status}&pageSize=2000`) });
  const rows: any[] = data?.rows ?? [];
  const { sel, toggle, setMany, clear } = useRangeSelection(useMemo(() => rows.map((r) => r.id), [rows]));
  useEffect(() => clear(), [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = rows.filter((r) => sel.has(r.id));
  const verify = useMutation({
    mutationFn: () => api.post('/review/verify', { sessionItemIds: selected.map((r) => r.id) }),
    onSuccess: (r: any) => { toast.ok(`${r.verified} count(s) verified`); clear(); refresh(); },
    onError: (e) => toast.err(e),
  });
  const counts: Record<string, number> = { COUNTED: s.stats.counted, DISCREPANCY: s.stats.discrepancy, PENDING_APPROVAL: s.stats.pendingApproval, RECOUNT: s.stats.recount, 'VERIFIED,ADJUSTED': s.stats.verified + s.stats.adjusted };
  const canAct = open && (status === 'COUNTED' || status === 'DISCREPANCY');

  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <Segmented value={status} onChange={setStatus} options={REVIEW_FILTERS.map(([k, l]) => ({ key: k as string, label: l, count: counts[k] }))} />
        <div className="flex-1" />
        {canAct && selected.length > 0 && <>
          {can('recount.manage') && <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setRecount(selected)}>Recount {selected.length}</Button>}
          {status === 'COUNTED' && can('count.review') && <Button variant="success" icon={<CheckCheck className="size-4" />} loading={verify.isPending} onClick={() => verify.mutate()}>Verify {selected.length}</Button>}
        </>}
      </div>
      {status === 'COUNTED' && rows.length > 0 && open && <div className="border-b border-line bg-zinc-50/60 px-4 py-2 text-xs text-zinc-500">These counts match the book balance. Verify them in bulk, or request a recount for spot checks.</div>}
      {isLoading ? <Loading /> : !rows.length ? <Empty icon={<CheckCheck className="size-5" />} title="Nothing here">No items in this state.</Empty> : (
        <div className="max-h-[62vh] overflow-auto scroll-thin">
          <table className="tbl">
            <thead><tr>
              {canAct && <th className="w-8"><input type="checkbox" className="size-4 accent-brand-600" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setMany(rows.map((r) => r.id), e.target.checked)} /></th>}
              <th>Rack & Bin</th><th>Material</th><th className="num">Book</th><th className="num">1st</th><th className="num">2nd</th><th className="num">3rd</th><th className="num">Difference</th><th className="num">Value</th><th>Counter</th><th>Status</th><th />
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={clsx(sel.has(r.id) && 'selected')}>
                  {canAct && <td><input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(r.id)} onClick={(e) => toggle(r.id, e.shiftKey)} readOnly /></td>}
                  <td className="mono font-medium">{r.rackBin}</td>
                  <td className="max-w-[260px]"><button onClick={() => setHistory(r.id)} className="block truncate text-left font-medium hover:text-brand-700">{r.description}</button><div className="mono text-zinc-500">{r.matCode}</div>
                    {r.lastRemarks && <div className="mt-0.5 truncate text-xs text-amber-700">“{r.lastRemarks}”</div>}</td>
                  <td className="num">{fmtNum(r.bookQty)}</td>
                  <td className="num">{fmtNum(r.count1)}</td>
                  <td className="num">{fmtNum(r.count2)}</td>
                  <td className="num">{fmtNum(r.count3)}</td>
                  <td className={clsx('num font-medium', r.difference ? (r.difference < 0 ? 'text-red-700' : 'text-amber-700') : 'text-emerald-700')}>{r.difference !== null && r.discrepancyStatus !== 'RESOLVED' ? fmtSigned(r.difference) : '0'}</td>
                  <td className="num text-[13px]">{r.valueDifference !== null && r.discrepancyStatus !== 'RESOLVED' ? fmtMoney(r.valueDifference, true) : '—'}</td>
                  <td className="mono text-xs text-zinc-500">{r.lastCounter}</td>
                  <td><StatusPill status={r.status} /><div className="mt-0.5 text-[11px] text-zinc-400">attempt {r.attempts}/{maxAttempts}</div></td>
                  <td className="text-right">
                    {open && r.status === 'DISCREPANCY' && can('discrepancy.resolve') && (
                      <Button size="sm" variant="secondary" icon={<Scale className="size-3.5" />}
                        onClick={() => setResolve({ id: r.discrepancyId, matCode: r.matCode, description: r.description, bookQty: r.bookQty, countedQty: r.finalQty, difference: r.difference, unitPrice: r.unitPrice, attempts: r.attempts })}>Resolve</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
      <ResolveModal disc={resolve} onClose={() => setResolve(null)} />
      <RecountModal items={recount} onClose={() => { setRecount(null); clear(); }} maxAttempts={maxAttempts} />
    </Card>
  );
}

// ------------------------------------------------------------------ Recounts
function Recounts({ s, open }: { s: any; open: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [builder, setBuilder] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['recounts', s.id], queryFn: () => api.get<any[]>(`/recounts?sessionId=${s.id}`) });
  const withdraw = useMutation({ mutationFn: (id: number) => api.post(`/recounts/${id}/cancel`), onSuccess: () => { toast.ok('Recount request withdrawn'); refresh(); }, onError: (e) => toast.err(e) });
  const pending = data?.filter((r) => r.status === 'PENDING').length ?? 0;
  return (
    <>
      {open && pending > 0 && can('assignment.manage', 'recount.manage') && (
        <div className="mb-4 flex items-center gap-3">
          <Notice tone="warning"><b>{pending}</b> recount request(s) need a Counter. The Counter who counted the item originally is excluded automatically.</Notice>
          <Button icon={<RotateCcw className="size-4" />} onClick={() => setBuilder(true)}>Assign recount</Button>
        </div>
      )}
      <Card padded={false}>
        {isLoading ? <Loading /> : !data?.length ? <Empty icon={<RotateCcw className="size-5" />} title="No recounts requested">Request recounts from the Review tab.</Empty> : (
          <table className="tbl">
            <thead><tr><th>Rack & Bin</th><th>Material</th><th className="num">Book</th><th className="num">Last count</th><th>Previous counters</th><th>Reason</th><th>Assignment</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="mono font-medium">{r.rackBin}</td>
                  <td><div className="max-w-[240px] truncate">{r.description}</div><div className="mono text-zinc-500">{r.matCode}</div></td>
                  <td className="num">{fmtNum(r.bookQty)}</td>
                  <td className="num">{fmtNum(r.lastCount)}</td>
                  <td className="mono text-xs">{r.previousCounters}</td>
                  <td className="max-w-[220px] text-[13px] text-zinc-600">{r.reason}<div className="text-xs text-zinc-400">{r.requestedBy} · {relTime(r.requestedAt)}</div></td>
                  <td className="mono text-xs">{r.assignmentCode ?? '—'}</td>
                  <td><StatusPill status={r.status} /></td>
                  <td>{open && r.status === 'PENDING' && can('recount.manage') && <Button size="sm" variant="ghost" onClick={() => withdraw.mutate(r.id)}>Withdraw</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {builder && <AssignmentBuilder open onClose={() => setBuilder(false)} sessionId={s.id} type="RECOUNT" />}
    </>
  );
}


// ------------------------------------------------------------------ Edit details (name, schedule, accountant)
function EditSessionModal({ s, onClose }: { s: any; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [name, setName] = useState(s.name);
  const [notes, setNotes] = useState(s.notes ?? '');
  const [schedule, setSchedule] = useState<ScheduleValue>(() => ({
    mode: 'schedule',
    start: toLocalInput(new Date(s.scheduledStartAt ?? s.createdAt)),
    end: s.plannedEndAt ? toLocalInput(new Date(s.plannedEndAt)) : '',
    accountantId: s.accountantId ?? null,
  }));
  const { start, end, hasEnd } = scheduleWindow(schedule);
  const m = useMutation({
    mutationFn: () => api.put(`/sessions/${s.id}`, {
      name: name.trim(), notes: notes.trim() || null,
      scheduledStartAt: start.toISOString(), plannedEndAt: hasEnd ? end.toISOString() : null, accountantId: schedule.accountantId,
    }),
    onSuccess: () => { toast.ok('Session updated'); refresh(); onClose(); },
    onError: (e) => toast.err(e),
  });
  return (
    <Modal open onClose={onClose} size="lg" title={`Edit ${s.code}`} description="Changes are recorded in the audit trail. A newly assigned accountant is notified."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={name.trim().length < 3 || (hasEnd && end <= start)} onClick={() => m.mutate()}>Save changes</Button></>}>
      <div className="mb-6 grid gap-3 md:grid-cols-2">
        <Field label="Session name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Instructions for the team"><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <ScheduleAndAccountant value={schedule} onChange={setSchedule} />
    </Modal>
  );
}
