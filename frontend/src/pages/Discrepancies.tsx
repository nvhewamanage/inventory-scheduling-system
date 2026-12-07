import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Scale, Stamp } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, Empty, Loading, PageHeader, SearchInput, Segmented, Select, Stat, StatusPill, Tabs } from '../components/ui';
import { ItemHistoryModal, ResolveModal } from '../components/workflow';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, fmtSigned, titleCase } from '../lib/format';

type Tab = 'issues' | 'adjustments';

export default function Discrepancies() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'issues';
  return (
    <>
      <PageHeader eyebrow="Operations" title="Discrepancies" description="Differences between book balance and physical count. Each stays open until resolved by a recount, by accepting the book balance, or by an approved stock adjustment." />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ key: 'issues', label: 'Discrepancies' }, { key: 'adjustments', label: 'Stock adjustment history' }]} />
      {tab === 'issues' ? <DiscrepancyList /> : <AdjustmentHistory />}
    </>
  );
}

function AdjustmentHistory() {
  const [decision, setDecision] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['approvals', 'history', decision], queryFn: () => api.get<any[]>(`/approvals${qs({ decision })}`) });
  const rows = data ?? [];
  return (
    <>
      <Segmented className="mb-4" value={decision} onChange={setDecision} options={[
        { key: '', label: 'All' }, { key: 'PENDING', label: 'Pending' }, { key: 'APPROVED', label: 'Approved' }, { key: 'REJECTED', label: 'Rejected' },
      ]} />
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<Stamp className="size-5" />} title="No stock adjustments" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>#</th><th>Material</th><th>Location</th><th className="num">Book → adjusted</th><th className="num">Value change</th><th>Proposed by</th><th>Decision</th><th>Decided by</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.id}</td>
                    <td><div className="max-w-[240px] truncate font-medium">{a.description}</div><div className="mono text-xs text-zinc-500">{a.matCode} · {a.sessionCode}</div></td>
                    <td className="mono text-[13px]">{a.locationCode}/{a.sloc}</td>
                    <td className="num">{fmtNum(a.previousQty)} → <b>{fmtNum(a.proposedQty)}</b></td>
                    <td className={clsx('num', a.changeValue < 0 ? 'text-red-700' : 'text-amber-700')}>{fmtMoney(a.changeValue)}</td>
                    <td className="text-[13px]">{a.requestedBy}<div className="text-xs text-zinc-400">{fmtDateTime(a.requestedAt)}</div></td>
                    <td><StatusPill status={a.decision} />{a.remarks && <div className="mt-0.5 max-w-[200px] truncate text-xs text-zinc-500">{a.remarks}</div>}</td>
                    <td className="text-[13px]">{a.decidedBy ?? '—'}<div className="text-xs text-zinc-400">{a.decidedAt ? fmtDateTime(a.decidedAt) : ''}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

const F = [['OPEN,RECOUNT,PENDING_APPROVAL', 'Unresolved'], ['OPEN', 'Open'], ['RECOUNT', 'In recount'], ['PENDING_APPROVAL', 'Pending approval'], ['RESOLVED', 'Resolved'], ['', 'All']] as const;

function DiscrepancyList() {
  const { can } = useAuth();
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? 'OPEN,RECOUNT,PENDING_APPROVAL');
  const [locationId, setLocationId] = useState('');
  const [q, setQ] = useState('');
  const [resolve, setResolve] = useState<any>(null);
  const [history, setHistory] = useState<number | null>(null);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const { data, isLoading } = useQuery({ queryKey: ['discrepancies', status, locationId, q], queryFn: () => api.get<any[]>(`/discrepancies${qs({ status, locationId, q })}`) });
  const rows = data ?? [];
  const net = rows.reduce((s, r) => s + Number(r.valueDifference), 0);
  const shortV = rows.filter((r) => r.valueDifference < 0).reduce((s, r) => s + Number(r.valueDifference), 0);
  const overV = rows.filter((r) => r.valueDifference > 0).reduce((s, r) => s + Number(r.valueDifference), 0);

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="In view" value={rows.length} sub={F.find((f) => f[0] === status)?.[1]} />
        <Stat label="Shortages" value={fmtMoney(shortV, true)} tone="critical" sub="Counted below book" />
        <Stat label="Surpluses" value={fmtMoney(overV, true)} tone="warning" sub="Counted above book" />
        <Stat label="Net value" value={fmtMoney(net, true)} tone={net < 0 ? 'critical' : 'default'} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>{F.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select className="w-auto" value={locationId} onChange={(e) => setLocationId(e.target.value)}><option value="">All locations</option>{locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</Select>
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="Mat code or description" />
      </div>
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<Scale className="size-5" />} title="No discrepancies" /> : (
          <div className="max-h-[68vh] overflow-auto scroll-thin">
            <table className="tbl">
              <thead><tr><th>Material</th><th>Location · Rack & Bin</th><th>Session</th><th className="num">Book</th><th className="num">Counted</th><th className="num">Difference</th><th className="num">Value</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[260px]"><button onClick={() => setHistory(r.sessionItemId)} className="block truncate text-left font-medium hover:text-brand-700">{r.description}</button><div className="mono text-zinc-500">{r.matCode}</div></td>
                    <td className="mono text-[13px]">{r.locationCode}/{r.sloc} · {r.rackBin}</td>
                    <td><Link to={`/sessions/${r.sessionId}?tab=review`} className="mono text-brand-700 hover:underline">{r.sessionCode}</Link></td>
                    <td className="num">{fmtNum(r.bookQty)}</td>
                    <td className="num">{fmtNum(r.countedQty)}<div className="text-[11px] text-zinc-400">attempt {r.attempts}</div></td>
                    <td className={clsx('num font-medium', r.difference < 0 ? 'text-red-700' : 'text-amber-700')}>{fmtSigned(r.difference)} <span className="text-xs font-normal text-zinc-400">{r.unit}</span></td>
                    <td className={clsx('num font-medium', r.valueDifference < 0 ? 'text-red-700' : 'text-amber-700')}>{fmtMoney(r.valueDifference)}</td>
                    <td><StatusPill status={r.status} />
                      {r.resolution && <div className="mt-1 text-[11.5px] text-zinc-500">{titleCase(r.resolution)} · {r.resolvedBy ?? 'system'} · {fmtDateTime(r.resolvedAt)}</div>}</td>
                    <td className="text-right">{r.status === 'OPEN' && can('discrepancy.resolve') && ['ACTIVE', 'REVIEW', 'DRAFT'].includes(r.sessionStatus) && <Button size="sm" variant="secondary" onClick={() => setResolve(r)}>Resolve</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ResolveModal disc={resolve} onClose={() => setResolve(null)} />
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
    </>
  );
}
