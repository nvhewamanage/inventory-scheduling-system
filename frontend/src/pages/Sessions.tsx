import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { StatusBar, StatusLegend } from '../components/charts';
import { NewSessionWizard } from '../components/NewSessionWizard';
import { Button, Card, Segmented, Empty, ErrorBox, Loading, PageHeader, SearchInput, Select, StatusPill } from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, pct } from '../lib/format';

const FILTERS = [
  ['open', 'Open', 'DRAFT,ACTIVE,REVIEW'], ['ACTIVE', 'Counting', 'ACTIVE'], ['REVIEW', 'In review', 'REVIEW'], ['DRAFT', 'Draft', 'DRAFT'],
  ['CLOSED', 'Closed', 'CLOSED'], ['all', 'All', ''],
] as const;

export default function Sessions() {
  const { can, user } = useAuth();
  const isAccountant = user!.role.code === 'ACCOUNTANT';
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('open');
  const [whose, setWhose] = useState<'mine' | 'all'>(isAccountant ? 'mine' : 'all');
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => { if (params.get('q')) setQ(params.get('q')!); }, [params]);
  const [locationId, setLocationId] = useState('');
  const [creating, setCreating] = useState(params.get('new') === '1');
  const status = FILTERS.find((f) => f[0] === filter)![2];
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const query = useQuery({ queryKey: ['sessions', status, q, locationId], queryFn: () => api.get<any[]>(`/sessions${qs({ status, q, locationId })}`) });
  const { isLoading, error } = query;
  const data = whose === 'mine' ? query.data?.filter((s) => s.accountantId === user!.id) : query.data;

  return (
    <>
      <PageHeader eyebrow={isAccountant ? 'My work' : 'Operations'} title={isAccountant ? 'My stock counts' : 'Stock counts'}
        description={isAccountant
          ? 'Material lists sent to you by the Finance Manager. Open a list and choose Divide among Counters.'
          : 'Plan, schedule and follow stock counts across branches, plants and depots.'}
        actions={can('session.manage') && <Button variant={isAccountant ? 'secondary' : 'primary'} icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New stock count</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {isAccountant && <Segmented value={whose} onChange={(v) => setWhose(v as 'mine' | 'all')} options={[{ key: 'mine', label: 'Sent to me' }, { key: 'all', label: 'Everyone' }]} />}
        <Segmented value={filter} onChange={setFilter} options={FILTERS.map(([k, l]) => ({ key: k as string, label: l }))} />
        <Select className="w-auto" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">All locations</option>
          {locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
        </Select>
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="Search code or name" />
      </div>
      <ErrorBox error={error} />
      <Card padded={false}>
        {isLoading ? <Loading /> : !data?.length ? (
          whose === 'mine' ? (
            <Empty icon={<ClipboardList className="size-5" />} title="No lists sent to you">When a Finance Manager sends you a material list, it appears here.</Empty>
          ) : (
            <Empty icon={<ClipboardList className="size-5" />} title="No stock counts found" action={can('session.manage') && <Button onClick={() => setCreating(true)}>Create the first one</Button>}>
              Choose a branch and its stores, schedule the count and send the list to an accountant.
            </Empty>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Session</th><th>Location · stores</th><th>Schedule</th><th>Accountant</th><th className="w-[24%]">Progress</th><th className="num">Items</th><th>Status</th></tr></thead>
              <tbody>
                {data.map((s) => {
                  const seg = { total: s.total, done: s.verified + s.adjusted, awaiting: s.counted, discrepancies: s.discrepancy + s.pendingApproval, recounts: s.recount, assigned: s.assigned, unassigned: s.unassigned };
                  return (
                    <tr key={s.id}>
                      <td>
                        <Link to={`/sessions/${s.id}`} className="font-medium text-zinc-900 hover:text-brand-700">{s.name}</Link>
                        <div className="mono text-zinc-500">{s.code}</div>
                      </td>
                      <td><span className="mono">{s.locationCode}</span> <span className="text-zinc-500">· {s.stores}</span></td>
                      <td className="text-[13px] whitespace-nowrap">
                        {s.scheduledStartAt ? fmtDateTime(s.scheduledStartAt) : <span className="text-zinc-400">Not scheduled</span>}
                        {s.plannedEndAt && <div className="text-xs text-zinc-500">until {fmtDateTime(s.plannedEndAt)}</div>}
                      </td>
                      <td className="text-[13px]">{s.accountantName ?? <span className="text-zinc-400">Unassigned</span>}</td>
                      <td>
                        <StatusBar data={seg} height={8} />
                        <div className="mt-1 text-xs text-zinc-500">{pct(seg.done, s.total)}% finalised{s.overdueAssignments ? <span className="ml-2 font-medium text-red-700">· {s.overdueAssignments} overdue</span> : null}</div>
                      </td>
                      <td className="num">{s.total.toLocaleString()}</td>
                      <td>
                        {s.unassigned > 0 && ['DRAFT', 'ACTIVE', 'REVIEW'].includes(s.status) && can('assignment.manage') && (s.accountantId === user!.id || !isAccountant)
                          ? <Link to={`/sessions/${s.id}?tab=assignments`}><Button size="sm" variant="accent" icon={<Users className="size-3.5" />}>Divide {s.unassigned.toLocaleString()}</Button></Link>
                          : <StatusPill status={s.status} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="border-t border-line px-4 py-3"><StatusLegend /></div>
          </div>
        )}
      </Card>
      <NewSessionWizard open={creating} onClose={() => { setCreating(false); if (params.get('new')) setParams({}); }} />
    </>
  );
}

