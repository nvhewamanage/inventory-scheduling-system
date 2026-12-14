import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ClipboardCheck, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Card, Empty, Loading, PageHeader, Pager, Progress, SearchInput, Segmented, StatusPill, Tabs } from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtNum, matNo, relTime } from '../lib/format';

const F = [['', 'Live', 'ACTIVE,OVERDUE,SCHEDULED'], ['OVERDUE', 'Overdue', 'OVERDUE'], ['ACTIVE', 'Active', 'ACTIVE'], ['SCHEDULED', 'Scheduled', 'SCHEDULED'], ['SUBMITTED', 'Submitted', 'SUBMITTED'], ['CANCELLED', 'Cancelled', 'CANCELLED']] as const;
type Tab = 'assignments' | 'recounts';

export default function Assignments() {
  const { user } = useAuth();
  const isAccountant = user!.role.code === 'ACCOUNTANT';
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'assignments';
  const recounts = useQuery({ queryKey: ['recounts', 'all'], queryFn: () => api.get<any[]>('/recounts') });
  const pending = recounts.data?.filter((r) => r.status === 'PENDING').length ?? 0;
  return (
    <>
      <PageHeader eyebrow={isAccountant ? 'My work' : 'Operations'} title={isAccountant ? 'Counters at work' : 'Assignments & recounts'}
        description={isAccountant ? 'Who is counting which part of the list, how far they are, and their deadlines. Recounts waiting for a Counter are on the second tab.' : undefined} />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t })} tabs={[
        { key: 'assignments', label: 'Assignments' },
        { key: 'recounts', label: 'Recounts', count: pending },
      ]} />
      {tab === 'assignments' ? <AssignmentList initial={params.get('status') ?? ''} /> : <RecountList rows={recounts.data} loading={recounts.isLoading} />}
    </>
  );
}

const PAGE = 25;

function AssignmentList({ initial }: { initial: string }) {
  const [f, setF] = useState(initial);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const status = F.find((x) => x[0] === f)?.[2] ?? '';
  const { data, isLoading } = useQuery({ queryKey: ['assignments', status], queryFn: () => api.get<any[]>(`/assignments${qs({ status })}`), refetchInterval: 30_000 });
  const t = q.trim().toLowerCase();
  const rows = (data ?? []).filter((a) => !t || [a.code, a.counterUsername, a.counterName, a.sessionCode, a.sessionName].some((v) => String(v ?? '').toLowerCase().includes(t)));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented value={f} onChange={(v) => { setF(v); setPage(1); }} options={F.map(([k, l]) => ({ key: k as string, label: l }))} />
        <SearchInput className="w-64" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search code, Counter or session" />
      </div>
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<ClipboardCheck className="size-5" />} title="No assignments" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Assignment</th><th>Stock count</th><th>Counter</th><th className="w-[16%]">Progress</th><th>Starts</th><th>Deadline</th><th>Status</th></tr></thead>
              <tbody>
                {rows.slice((page - 1) * PAGE, page * PAGE).map((a) => (
                  <tr key={a.id}>
                    <td><span className="mono font-semibold">{a.code}</span> {a.type === 'RECOUNT' && <Badge tone="warning">Recount</Badge>}</td>
                    <td><Link to={`/sessions/${a.sessionId}?tab=assignments`} className="font-medium hover:text-brand-600">{a.sessionName}</Link><div className="mono text-xs text-zinc-500">{a.sessionCode} · {a.locationCode}</div></td>
                    <td><span className="mono">{a.counterUsername}</span><div className="text-xs text-zinc-500">{a.counterName}</div></td>
                    <td><Progress value={a.status === 'SUBMITTED' ? a.items : a.drafted} max={a.items} tone={a.status === 'SUBMITTED' ? 'good' : 'brand'} /><div className="mt-1 text-xs text-zinc-500 tabular-nums">{a.status === 'SUBMITTED' ? a.items : a.drafted} / {a.items}</div></td>
                    <td className="text-[13px]">{fmtDateTime(a.startAt)}</td>
                    <td className={clsx('text-[13px]', a.status === 'OVERDUE' && 'font-medium text-red-700')}>{fmtDateTime(a.deadlineAt)}<div className="text-xs text-zinc-400">{relTime(a.deadlineAt)}</div></td>
                    <td><StatusPill status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line"><Pager page={page} pageSize={PAGE} total={rows.length} onPage={setPage} /></div>
      </Card>
    </>
  );
}

function RecountList({ rows, loading }: { rows?: any[]; loading: boolean }) {
  const [f, setF] = useState('PENDING');
  const list = (rows ?? []).filter((r) => !f || r.status === f);
  const count = (s: string) => (rows ?? []).filter((r) => !s || r.status === s).length;
  return (
    <>
      <Segmented className="mb-4" value={f} onChange={setF} options={[
        { key: 'PENDING', label: 'Waiting for a Counter', count: count('PENDING') },
        { key: 'ASSIGNED', label: 'In progress', count: count('ASSIGNED') },
        { key: 'COMPLETED', label: 'Completed', count: count('COMPLETED') },
        { key: '', label: 'All', count: count('') },
      ]} />
      <Card padded={false}>
        {loading ? <Loading /> : !list.length ? <Empty icon={<RotateCcw className="size-5" />} title="No recounts here" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Material</th><th>Stock count</th><th className="num">Book</th><th className="num">Last count</th><th>Counted before by</th><th>Reason</th><th>Assignment</th><th>Status</th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td><div className="max-w-[240px] truncate font-medium">{r.description}</div><div className="mono text-xs text-zinc-500">{matNo(r.matCode)} · {r.rackBin}</div></td>
                    <td><Link to={`/sessions/${r.sessionId}?tab=recounts`} className="mono hover:text-brand-600">{r.sessionCode}</Link></td>
                    <td className="num">{fmtNum(r.bookQty)}</td>
                    <td className="num">{fmtNum(r.lastCount)}</td>
                    <td className="mono text-xs">{r.previousCounters}</td>
                    <td className="max-w-[220px] text-[13px] text-zinc-600">{r.reason}<div className="text-xs text-zinc-400">{r.requestedBy} · {relTime(r.requestedAt)}</div></td>
                    <td className="mono text-xs">{r.assignmentCode ?? '—'}</td>
                    <td><StatusPill status={r.status} label={r.status === 'PENDING' ? 'Waiting' : undefined} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {f === 'PENDING' && list.length > 0 && <p className="mt-3 text-[12.5px] text-zinc-500">Open the stock count's Recounts tab to assign these to a Counter who didn't count the item before.</p>}
    </>
  );
}
