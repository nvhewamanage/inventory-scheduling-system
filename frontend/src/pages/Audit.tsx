import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ScrollText } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Badge, Card, Empty, Input, Loading, Notice, PageHeader, Pager, SearchInput, Select } from '../components/ui';
import { api, qs } from '../lib/api';
import { fmtDateTime } from '../lib/format';

const AREAS = [
  ['session', 'Stock counts'], ['assignment', 'Assignments'], ['recount', 'Recounts'], ['discrepancy', 'Discrepancies'], ['approval', 'Stock adjustments'],
  ['stock_record', 'Material records'], ['import', 'Excel imports'], ['document', 'Documents'], ['report', 'Report exports'],
  ['user', 'User accounts & sign-ins'], ['role', 'Roles & permissions'], ['location', 'Locations'], ['store', 'Stores'], ['config', 'Settings'],
] as const;

const tone = (a: string): any => (a.includes('REJECT') || a.includes('CANCEL') || a.includes('FAILED') || a.includes('REVOKE') ? 'critical' : a.includes('APPROVE') || a.includes('VERIFY') || a.includes('CLOSE') ? 'good' : a.includes('OVERDUE') || a.includes('EXPIRE') || a.includes('RECOUNT') ? 'warning' : 'neutral');

export default function Audit() {
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [username, setUsername] = useState('');
  const [entityType, setEntityType] = useState('');
  const users = useQuery({ queryKey: ['users', 'audit'], queryFn: () => api.get<any[]>('/users?includeCounters=1') });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => setPage(1), [q, action, username, entityType, from, to]);
  const { data, isLoading } = useQuery({ queryKey: ['audit', q, action, username, entityType, from, to, page], queryFn: () => api.get<any>(`/audit${qs({ q, action, username, entityType, from, to, page, pageSize: 50 })}`), placeholderData: (p) => p });
  return (
    <>
      <PageHeader eyebrow="Insights" title="Audit trail" description="A permanent record of user, administrative and inventory activity. Filter by person, area, action or date. Entries cannot be edited or deleted." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="Search activity" />
        <Select className="w-auto" value={username} onChange={(e) => setUsername(e.target.value)}>
          <option value="">All users</option>
          <option value="system">System (automatic)</option>
          {users.data?.map((u) => <option key={u.id} value={u.username}>{u.fullName} ({u.username})</option>)}
        </Select>
        <Select className="w-auto" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
          <option value="">All areas</option>
          {AREAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Select className="w-auto" value={action} onChange={(e) => setAction(e.target.value)}><option value="">All actions</option>{data?.actions.map((a: string) => <option key={a} value={a}>{humanize(a)}</option>)}</Select>
        <Input type="date" className="w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-zinc-400">–</span>
        <Input type="date" className="w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Card padded={false}>
        {isLoading ? <Loading /> : !data?.rows.length ? <Empty icon={<ScrollText className="size-5" />} title="No entries" /> : (
          <table className="tbl">
            <thead><tr><th className="w-6" /><th>When</th><th>User</th><th>Action</th><th>Summary</th><th>Record</th></tr></thead>
            <tbody>
              {data.rows.map((r: any) => (
                <Fragment key={r.id}>
                  <tr className="cursor-pointer" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <td className="text-zinc-400">{r.details ? (open === r.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />) : null}</td>
                    <td className="text-[13px] whitespace-nowrap">{fmtDateTime(r.loggedAt)}</td>
                    <td className="mono">{r.username ?? 'system'}</td>
                    <td><Badge tone={tone(r.action)}>{humanize(r.action)}</Badge></td>
                    <td className="text-[13px]">{r.summary}</td>
                    <td className="mono text-xs text-zinc-500">{r.entityType ? `${humanize(r.entityType)} ${r.entityId ?? ''}` : ''}</td>
                  </tr>
                  {open === r.id && r.details && (
                    <tr><td colSpan={6} className="!bg-zinc-50"><Details d={r.details} />{r.ip && <div className="mt-2 text-xs text-zinc-500">Signed in from {r.ip.replace('::ffff:', '')}</div>}</td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        <div className="border-t border-line"><Pager page={page} pageSize={50} total={data?.total ?? 0} onPage={setPage} /></div>
      </Card>
      <div className="mt-3"><Notice>Temporary Counter activity is attributed by username, so it remains traceable after their login expires.</Notice></div>
    </>
  );
}

const humanize = (s: string) => s.replace(/[_.]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function fmtValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length > 12 ? `${v.length} items` : v.map(fmtValue).join(', ');
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${humanize(k)}: ${fmtValue(x)}`).join(' · ');
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return String(v);
}

function Details({ d }: { d: unknown }) {
  const obj = (typeof d === 'object' && d) ? (d as Record<string, unknown>) : { details: d };
  return (
    <dl className="grid grid-cols-[180px_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-line bg-white p-3 text-[13px]">
      {Object.entries(obj).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-zinc-500">{humanize(k)}</dt>
          <dd className="text-zinc-800">{fmtValue(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
