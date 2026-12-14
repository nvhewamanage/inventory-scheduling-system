import { useQuery } from '@tanstack/react-query';
import AccountantDashboard from './AccountantDashboard';
import AdminDashboard from './AdminDashboard';
import {
  AlarmClock, ArrowRight, BookOpenCheck, Boxes, CalendarClock, ClipboardList, KeyRound, Package, RotateCcw, Scale, Stamp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CountTrend, Ring, StatusBar, StatusLegend } from '../../components/charts';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Stat, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtSigned, matNo, pct, relTime } from '../../lib/format';

export default function Dashboard() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<any>('/dashboard/summary'), refetchInterval: 30_000 });
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const role = user!.role.code;
  if (role === 'BRANCH_MANAGER') return <BranchDashboard d={data} />;
  if (role === 'STOCK_MANAGER') return <StockDashboard d={data} />;
  if (role === 'HEAD' || role === 'FINANCE_MANAGER') return <AdminDashboard d={data} />;
  if (role === 'ACCOUNTANT') return <AccountantDashboard d={data} />;
  return <FinanceDashboard d={data} accountant={false} />;
}

const I = 'size-4';

// Head (System Administrator) dashboard lives in ./AdminDashboard.tsx

// Finance Manager / Accountant
function FinanceDashboard({ d, accountant }: { d: any; accountant: boolean }) {
  const k = d.kpis;
  return (
    <>
      <Highlights actions={<>
        <Link to="/review"><Button variant="secondary" icon={<BookOpenCheck className={I} />}>Check counts</Button></Link>
        <Link to="/sessions?new=1"><Button icon={<ClipboardList className={I} />}>New stock count</Button></Link>
      </>} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <Stat label="Counting now" value={k.activeAssignments} sub={`${k.scheduledAssignments} scheduled`} icon={<CalendarClock className={I} />} tone="brand" to="/assignments" />
        <Stat label="Overdue" value={k.overdueAssignments} sub={k.overdueAssignments ? 'Extend or reassign' : 'All on time'} icon={<AlarmClock className={I} />} tone={k.overdueAssignments ? 'critical' : 'good'} to="/assignments?status=OVERDUE" />
        <Stat label="Awaiting verification" value={k.awaitingVerification} sub="Matched counts to confirm" icon={<BookOpenCheck className={I} />} tone={k.awaitingVerification ? 'warning' : 'good'} to="/review" />
        <Stat label="Recounts to assign" value={k.pendingRecounts} sub="Needs an eligible Counter" icon={<RotateCcw className={I} />} tone={k.pendingRecounts ? 'warning' : 'good'} to="/review?tab=recounts" />
        <Stat label="Open discrepancies" value={k.openDiscrepancies} sub={fmtMoney(k.openDiscrepancyValue, true) + ' exposure'} icon={<Scale className={I} />} tone={k.openDiscrepancies ? 'critical' : 'good'} to="/discrepancies" />
        <Stat label={accountant ? 'Adjustments pending' : 'Reset requests'} value={accountant ? k.pendingApprovals : k.pendingResets}
          sub={accountant ? 'With Branch Managers' : 'Counter passwords'} icon={accountant ? <Stamp className={I} /> : <KeyRound className={I} />}
          tone={(accountant ? k.pendingApprovals : k.pendingResets) ? 'warning' : 'good'} to={accountant ? '/discrepancies?status=PENDING_APPROVAL' : '/counters?tab=resets'} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <SessionsCard sessions={d.sessions} className="xl:col-span-2" />
        <Card title="Needs attention" subtitle="Overdue or due within 24h" padded={false}>
          {!d.attention.length ? <Empty title="Nothing urgent">Every active assignment is on schedule.</Empty> : (
            <ul className="divide-y divide-zinc-100">
              {d.attention.map((a: any) => (
                <li key={a.id}>
                  <Link to={`/sessions/${a.sessionId}?tab=assignments`} className="flex items-center gap-3 px-5 py-3 hover:bg-zinc-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-medium"><span className="mono">{a.code}</span> · {a.counter}</div>
                      <div className="mt-0.5 text-xs text-zinc-500">{a.sessionCode} · {a.drafted}/{a.items} counted · due {fmtDateTime(a.deadlineAt)}</div>
                    </div>
                    <StatusPill status={a.status} label={a.status === 'OVERDUE' ? `Overdue ${relTime(a.deadlineAt).replace(' ago', '')}` : `Due ${relTime(a.deadlineAt)}`} tone={a.status === 'OVERDUE' ? 'critical' : 'warning'} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {d.upcoming.length > 0 && (
            <div className="border-t border-line px-5 py-3">
              <div className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Scheduled to start</div>
              {d.upcoming.slice(0, 4).map((a: any) => (
                <div key={a.id} className="flex items-center justify-between py-1 text-[13px]">
                  <span><span className="mono">{a.code}</span> · {a.counter} · {a.items} items</span>
                  <span className="text-zinc-500">{relTime(a.startAt)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Count activity" subtitle="Counts submitted per day, last 14 days" className="xl:col-span-2"><CountTrend data={d.trend} /></Card>
        {accountant ? <TopDiscrepancies rows={d.topDiscrepancies} compact /> : <CountersCard c={d.counters} pendingResets={k.pendingResets} />}
      </div>
      {!accountant && <div className="mt-5"><TopDiscrepancies rows={d.topDiscrepancies} /></div>}
    </>
  );
}

// Branch Manager
function BranchDashboard({ d }: { d: any }) {
  const k = d.kpis;
  const loc = d.locations[0];
  return (
    <>
      <Highlights actions={<Link to="/approvals"><Button icon={<Stamp className={I} />}>Approvals{k.pendingApprovals ? ` (${k.pendingApprovals})` : ''}</Button></Link>} />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Awaiting your approval" value={k.pendingApprovals} sub="Official stock adjustments" icon={<Stamp className={I} />} tone={k.pendingApprovals ? 'warning' : 'good'} to="/approvals" />
        <Stat label="Counts in progress" value={k.openSessions} sub={`${k.activeAssignments} Counters active`} icon={<ClipboardList className={I} />} tone="brand" to="/sessions" />
        <Stat label="Open discrepancies" value={k.openDiscrepancies} sub={fmtMoney(k.openDiscrepancyValue, true) + ' at stake'} icon={<Scale className={I} />} tone={k.openDiscrepancies ? 'critical' : 'good'} to="/discrepancies" />
        <Stat label="Book value" value={fmtMoney(k.bookValue, true)} sub={`${fmtNum(k.stockRecords)} stock records`} icon={<Package className={I} />} to="/inventory" />
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Adjustments awaiting decision" subtitle="Proposed by Finance after counting" className="xl:col-span-2" padded={false}
          actions={<Link to="/approvals" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Open approvals</Link>}>
          {!d.pendingApprovals.length ? <Empty icon={<Stamp className="size-5" />} title="No adjustments waiting">You'll be notified when Finance proposes one.</Empty> : (
            <table className="tbl">
              <thead><tr><th>Material</th><th className="num">Book → proposed</th><th className="num">Value change</th><th>Proposed by</th><th /></tr></thead>
              <tbody>
                {d.pendingApprovals.map((a: any) => (
                  <tr key={a.id}>
                    <td><div className="font-medium">{a.description}</div><div className="mono text-zinc-500">{matNo(a.matCode)}</div></td>
                    <td className="num">{fmtNum(a.previousQty)} → <b>{fmtNum(a.proposedQty)}</b></td>
                    <td className={`num font-medium ${a.changeValue < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{fmtMoney(a.changeValue)}</td>
                    <td className="text-zinc-600">{a.requestedBy}<div className="text-xs text-zinc-400">{relTime(a.requestedAt)}</div></td>
                    <td><Link to="/approvals"><Button size="sm" variant="secondary">Review</Button></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Count accuracy" subtitle="1st counts that matched the book">
          <div className="flex items-center gap-5">
            <Ring value={loc?.firstCountAccuracy ?? null} size={88} label="First-count accuracy" />
            <div className="space-y-1.5 text-sm">
              <div className="text-zinc-500">Last closed count</div>
              <div className="font-medium">{loc?.lastClosedAt ? fmtDate(loc.lastClosedAt) : 'None yet'}</div>
              <div className="text-zinc-500">Net open variance</div>
              <div className={`font-medium ${loc?.netVarianceValue < 0 ? 'text-red-700' : ''}`}>{fmtMoney(loc?.netVarianceValue ?? 0)}</div>
            </div>
          </div>
        </Card>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <SessionsCard sessions={d.sessions} />
        <TopDiscrepancies rows={d.topDiscrepancies} compact />
      </div>
    </>
  );
}

// Stock Manager
function StockDashboard({ d }: { d: any }) {
  const k = d.kpis;
  return (
    <>
      <Highlights actions={<Link to="/inventory"><Button icon={<Package className={I} />}>Material list</Button></Link>} />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Stock records" value={fmtNum(k.stockRecords)} sub="Across your stores" icon={<Package className={I} />} tone="brand" to="/inventory" />
        <Stat label="Book value" value={fmtMoney(k.bookValue, true)} icon={<Boxes className={I} />} />
        <Stat label="Counts in progress" value={k.openSessions} sub="Their records are locked" icon={<ClipboardList className={I} />} to="/sessions" />
        <Stat label="Open discrepancies" value={k.openDiscrepancies} sub="Handled by Finance" icon={<Scale className={I} />} />
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <SessionsCard sessions={d.sessions} />
        <Card title="Your stores" padded={false}><LocationTable rows={d.locations} /></Card>
      </div>
    </>
  );
}

// shared blocks
function SessionsCard({ sessions, className }: { sessions: any[]; className?: string }) {
  return (
    <Card title="Sessions in progress" subtitle="Item status across each open stock count" className={className} padded={false}
      actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">All sessions</Link>}>
      {!sessions.length ? <Empty icon={<ClipboardList className="size-5" />} title="No open sessions" /> : (
        <>
          <ul className="divide-y divide-zinc-100">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link to={`/sessions/${s.id}`} className="block px-5 py-3.5 hover:bg-zinc-50">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="mono text-zinc-500">{s.code}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
                    <Badge>{s.locationCode}</Badge>
                    <StatusPill status={s.status} />
                  </div>
                  <StatusBar data={s} />
                  <div className="mt-1.5 flex justify-between text-xs text-zinc-500">
                    <span>{s.counted.toLocaleString()} of {s.total.toLocaleString()} counted</span>
                    <span className="font-medium text-zinc-700 tabular-nums">{pct(s.done, s.total)}% finalised</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-line px-5 py-3"><StatusLegend /></div>
        </>
      )}
    </Card>
  );
}

function LocationTable({ rows }: { rows: any[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Location</th><th className="num">Stores</th><th className="num">Records</th><th className="num">Open counts</th><th className="num">Open disc.</th><th className="num">1st-count match</th><th>Last closed</th></tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>
                <div className="flex items-center gap-2"><span className="mono font-medium">{l.code}</span> <span className="text-zinc-600">{l.name}</span></div>
                <div className="mt-0.5 flex gap-1.5"><Badge tone={l.type === 'DEPOT' ? 'violet' : 'info'}>{l.type}</Badge>{l.status !== 'ACTIVE' && <StatusPill status={l.status} />}</div>
              </td>
              <td className="num">{l.stores}</td>
              <td className="num">{fmtNum(l.records)}</td>
              <td className="num">{l.openSessions || '—'}</td>
              <td className="num">{l.openDiscrepancies ? <span className="font-medium text-red-700">{l.openDiscrepancies}</span> : '—'}</td>
              <td className="num">{l.firstCountAccuracy === null ? '—' : `${l.firstCountAccuracy}%`}</td>
              <td className="text-zinc-600">{l.lastClosedAt ? fmtDate(l.lastClosedAt) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TopDiscrepancies({ rows, compact }: { rows: any[]; compact?: boolean }) {
  return (
    <Card title="Largest open discrepancies" subtitle="By absolute value impact" padded={false}
      actions={<Link to="/discrepancies" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">View all</Link>}>
      {!rows.length ? <Empty icon={<Scale className="size-5" />} title="No open discrepancies" /> : (
        <div className="overflow-x-auto"><table className="tbl">
          <thead><tr><th>Material</th>{!compact && <th>Session</th>}<th className="num">Difference</th><th className="num">Value</th>{!compact && <th>Status</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><div className="max-w-[220px] truncate font-medium">{r.description}</div><div className="mono text-zinc-500">{matNo(r.matCode)}</div></td>
                {!compact && <td><Link className="mono whitespace-nowrap text-zinc-600 hover:text-zinc-900" to={`/sessions/${r.sessionId}?tab=review`}>{r.sessionCode}</Link></td>}
                <td className="num">{fmtSigned(r.difference)} <span className="text-xs text-zinc-400">{r.unit}</span></td>
                <td className={`num font-medium ${r.valueDifference < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{fmtMoney(r.valueDifference, true)}</td>
                {!compact && <td><StatusPill status={r.status} /></td>}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </Card>
  );
}

function CountersCard({ c, pendingResets }: { c: any; pendingResets: number }) {
  if (!c) return null;
  return (
    <Card title="Temporary Counters" subtitle="Login validity" actions={<Link to="/counters" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Manage</Link>}>
      <div className="grid grid-cols-3 gap-3 text-center">
        {[['Active', c.active, 'text-zinc-900'], ['Expiring < 2h', c.expiringSoon, c.expiringSoon ? 'text-amber-700' : 'text-zinc-900'], ['Expired', c.expired, 'text-zinc-400']].map(([l, v, cls]) => (
          <div key={l as string} className="rounded-lg bg-zinc-50 py-3">
            <div className={`text-2xl font-semibold tabular-nums ${cls}`}>{v}</div>
            <div className="mt-0.5 text-xs text-zinc-500">{l}</div>
          </div>
        ))}
      </div>
      {pendingResets > 0 && (
        <Link to="/counters?tab=resets" className="mt-4 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <span><KeyRound className="mr-1.5 inline size-4" />{pendingResets} password reset request{pendingResets > 1 ? 's' : ''} to authorize</span>
          <ArrowRight className="size-4" />
        </Link>
      )}
      <p className="mt-4 text-xs text-zinc-500">Expired Counters keep their full history of assignments and counts for audit.</p>
    </Card>
  );
}

/** Page-level actions for a dashboard (no section heading). */
function Highlights({ actions }: { actions?: React.ReactNode }) {
  if (!actions) return null;
  return <div className="mt-1 mb-4 flex flex-wrap items-center justify-end gap-2">{actions}</div>;
}
