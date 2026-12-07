import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlarmClock, ArrowRight, BookOpenCheck, Building2, CheckCircle2, ClipboardList, KeyRound, MapPinOff, Plus, RotateCcw, Scale, Settings,
  Stamp, Timer, UserPlus, Users, Warehouse,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Empty, Progress, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, pct, relTime } from '../../lib/format';

const I = 'size-4';

/** System Administrator dashboard: what needs action first, then the state of the organisation. */
export default function AdminDashboard({ d }: { d: any }) {
  const k = d.kpis;
  const users = useQuery({ queryKey: ['users', 'dashboard'], queryFn: () => api.get<any[]>('/users') });
  const stores = useQuery({ queryKey: ['stores', 'all'], queryFn: () => api.get<any[]>('/stores') });
  const counters = useQuery({ queryKey: ['counters'], queryFn: () => api.get<any[]>('/counters') });

  const staff = users.data ?? [];
  const unscoped = staff.filter((u) => ['BRANCH_MANAGER', 'STOCK_MANAGER'].includes(u.roleCode) && u.status === 'ACTIVE' && !u.locationIds.length);
  const activeCounters = (counters.data ?? []).filter((c) => c.status === 'ACTIVE');
  const expiring = activeCounters
    .filter((c) => c.validUntil && new Date(c.validUntil).getTime() - Date.now() < 24 * 3600_000)
    .sort((a, b) => new Date(a.validUntil).getTime() - new Date(b.validUntil).getTime());
  const branches = d.locations.filter((l: any) => l.type !== 'DEPOT');
  const depots = d.locations.filter((l: any) => l.type === 'DEPOT');

  const actions: ActionItem[] = [
    { n: k.pendingResets, icon: <KeyRound className={I} />, title: 'Counter password resets to authorize', detail: 'Requested by Accountants', to: '/security', tone: 'warning' },
    { n: k.overdueAssignments, icon: <AlarmClock className={I} />, title: 'Overdue counting assignments', detail: 'Extend the deadline or reassign', to: '/assignments?status=OVERDUE', tone: 'critical' },
    { n: k.pendingApprovals, icon: <Stamp className={I} />, title: 'Stock adjustments awaiting approval', detail: 'Branch Manager decision required', to: '/approvals', tone: 'warning' },
    { n: k.pendingRecounts, icon: <RotateCcw className={I} />, title: 'Recounts waiting for a Counter', detail: 'Assign to a different Counter', to: '/assignments?tab=recounts', tone: 'warning' },
    { n: k.openDiscrepancies, icon: <Scale className={I} />, title: 'Unresolved discrepancies', detail: `${fmtMoney(k.openDiscrepancyValue, true)} value at stake`, to: '/discrepancies', tone: 'critical' },
    { n: k.awaitingVerification, icon: <BookOpenCheck className={I} />, title: 'Counts awaiting verification', detail: 'Matched counts to confirm', to: '/review', tone: 'info' },
    { n: expiring.length, icon: <Timer className={I} />, title: 'Counter logins expiring within 24 hours', detail: 'Extend if counting continues', to: '/counters', tone: 'info' },
    { n: unscoped.length, icon: <MapPinOff className={I} />, title: 'Managers without an assigned branch', detail: 'They cannot see any location', to: '/users', tone: 'warning' },
  ];
  const rank = { critical: 0, warning: 1, info: 2 };
  const open = actions.filter((a) => a.n > 0).sort((a, b) => rank[a.tone] - rank[b.tone]);
  const urgent = open.filter((a) => a.tone === 'critical').length;

  // branch-wise progress from open sessions
  const progress = new Map<string, { total: number; counted: number; done: number; sessions: number }>();
  d.sessions.forEach((s: any) => {
    const p = progress.get(s.locationCode) ?? { total: 0, counted: 0, done: 0, sessions: 0 };
    p.total += s.total; p.counted += s.counted; p.done += s.done; p.sessions += 1;
    progress.set(s.locationCode, p);
  });

  return (
    <>
      <div className="mt-1 mb-4 flex flex-wrap items-center justify-end gap-2">
        <Link to="/users?new=1"><Button variant="secondary" icon={<UserPlus className={I} />}>Add user</Button></Link>
        <Link to="/sessions?new=1"><Button icon={<Plus className={I} />}>New stock count</Button></Link>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Action required" className="flex flex-col xl:col-span-2" bodyClass="flex-1"
          subtitle={open.length ? `${open.length} area${open.length > 1 ? 's' : ''} need attention${urgent ? ` · ${urgent} urgent` : ''}` : 'Nothing is waiting on you'}>
          {!open.length ? (
            <div className="tile flex h-full min-h-[240px] flex-col items-center justify-center p-8 text-center">
              <span className="grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-6" /></span>
              <div className="mt-3 text-[15px] font-semibold">All clear</div>
              <p className="mt-1 max-w-sm text-[13px] text-zinc-500">No approvals, password resets, overdue work or open issues need your attention right now.</p>
            </div>
          ) : (
            <div className="grid h-full auto-rows-fr gap-3 sm:grid-cols-2">
              {open.map((a, i) => <ActionTile key={a.title} a={a} wide={open.length % 2 === 1 && i === open.length - 1} />)}
            </div>
          )}
        </Card>

        <Card title="System at a glance" padded={false}>
          <dl className="divide-y divide-zinc-100">
            <Glance icon={<Users className={I} />} label="Staff users" value={users.data ? `${staff.filter((u) => u.status === 'ACTIVE').length}` : '…'} sub={users.data ? `${staff.length} accounts in total` : undefined} to="/users" />
            <Glance icon={<Building2 className={I} />} label="Branches & plants" value={branches.length} sub={`${branches.filter((l: any) => l.status === 'ACTIVE').length} active`} to="/locations" />
            <Glance icon={<Building2 className={I} />} label="Depots" value={depots.length} sub={depots.length ? `${depots.filter((l: any) => l.status === 'ONBOARDING').length} onboarding` : 'None added yet'} to="/locations?tab=depots" />
            <Glance icon={<Warehouse className={I} />} label="Stores" value={stores.data ? stores.data.length : '…'} sub={`${fmtNum(k.stockRecords)} stock records`} to="/locations?tab=stores" />
            <Glance icon={<ClipboardList className={I} />} label="Open stock counts" value={k.openSessions} sub={`${k.activeAssignments} assignments counting now`} to="/sessions" />
            <Glance icon={<KeyRound className={I} />} label="Active Counter logins" value={counters.data ? activeCounters.length : '…'} sub={`${(counters.data ?? []).filter((c) => c.status === 'EXPIRED').length} expired, history kept`} to="/counters" />
          </dl>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Stocktaking progress by branch" subtitle="Open stock counts, finalised items" className="xl:col-span-2" padded={false}
          actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">All stock counts</Link>}>
          <ul className="divide-y divide-zinc-100">
            {d.locations.map((l: any) => {
              const p = progress.get(l.code);
              return (
                <li key={l.id} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] items-center gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2"><span className="mono font-semibold">{l.code}</span>{l.status !== 'ACTIVE' && <StatusPill status={l.status} />}</div>
                    <div className="truncate text-[13px] text-zinc-500">{l.name}</div>
                  </div>
                  {p ? (
                    <div>
                      <div className="mb-1 flex justify-between text-[12.5px]">
                        <span className="text-zinc-600">{p.sessions} open count{p.sessions > 1 ? 's' : ''} · {fmtNum(p.counted)} / {fmtNum(p.total)} counted</span>
                        <span className="font-medium tabular-nums">{pct(p.done, p.total)}%</span>
                      </div>
                      <Progress value={p.done} max={p.total} tone="good" />
                    </div>
                  ) : (
                    <div className="text-[13px] text-zinc-500">{l.lastClosedAt ? `No open count · last closed ${fmtDate(l.lastClosedAt)}` : 'No stock count yet'}</div>
                  )}
                  <div className="text-right text-[12.5px] whitespace-nowrap">
                    {l.openDiscrepancies ? <Badge tone="critical">{l.openDiscrepancies} open issues</Badge> : <span className="text-zinc-400">No open issues</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Counter logins expiring" subtitle="Within the next 24 hours" padded={false}
          actions={<Link to="/counters" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Manage</Link>}>
          {!expiring.length ? <Empty icon={<Timer className="size-5" />} title="No logins expiring soon" /> : (
            <ul className="divide-y divide-zinc-100">
              {expiring.slice(0, 6).map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="mono text-[13px] font-semibold">{c.username}</div>
                    <div className="truncate text-[12.5px] text-zinc-500">{c.fullName}{c.openAssignments ? ` · ${c.openAssignments} open assignment${c.openAssignments > 1 ? 's' : ''}` : ''}</div>
                  </div>
                  <span className={clsx('text-[12.5px] font-medium whitespace-nowrap', new Date(c.validUntil).getTime() - Date.now() < 2 * 3600_000 ? 'text-red-700' : 'text-amber-700')}>
                    {relTime(c.validUntil)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Recent system activity" subtitle="Latest entries from the audit trail" className="xl:col-span-2" padded={false}
          actions={<Link to="/audit" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Audit trail</Link>}>
          {!d.recentActivity.length ? <Empty title="No activity yet" /> : (
            <table className="tbl">
              <thead><tr><th>When</th><th>User</th><th>Activity</th></tr></thead>
              <tbody>
                {d.recentActivity.slice(0, 8).map((a: any) => (
                  <tr key={a.id}>
                    <td className="text-[13px] whitespace-nowrap text-zinc-500">{fmtDateTime(a.loggedAt)}</td>
                    <td className="mono text-[12.5px]">{a.username ?? 'system'}</td>
                    <td className="text-[13px]">{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Administration" subtitle="Common tasks">
          <div className="grid gap-2">
            <Shortcut to="/users?new=1" icon={<UserPlus className={I} />} label="Add a staff user" />
            <Shortcut to="/counters?new=1" icon={<KeyRound className={I} />} label="Issue a Counter login" />
            <Shortcut to="/locations?new=location" icon={<Building2 className={I} />} label="Add a branch or depot" />
            <Shortcut to="/users?tab=roles" icon={<Users className={I} />} label="Review role permissions" />
            <Shortcut to="/settings" icon={<Settings className={I} />} label="System settings" />
          </div>
        </Card>
      </div>
    </>
  );
}

interface ActionItem { n: number; icon: ReactNode; title: string; detail: string; to: string; tone: 'critical' | 'warning' | 'info' }

const TONE = {
  critical: { chip: 'bg-red-50 text-red-700', label: 'Urgent', accent: 'before:bg-red-500' },
  warning: { chip: 'bg-amber-50 text-amber-700', label: 'Action needed', accent: 'before:bg-amber-400' },
  info: { chip: 'bg-blue-50 text-blue-700', label: 'To review', accent: 'before:bg-blue-500' },
} as const;

/** One actionable item: priority (icon + text label, not colour alone), count, what to do, and a link. */
function ActionTile({ a, wide }: { a: ActionItem; wide: boolean }) {
  const t = TONE[a.tone];
  return (
    <Link to={a.to}
      className={clsx('tile group relative flex min-h-[132px] flex-col overflow-hidden p-4 transition hover:border-zinc-300 hover:shadow-[0_2px_10px_rgba(0,0,0,0.05)]',
        'before:absolute before:inset-y-0 before:left-0 before:w-[3px]', t.accent, wide && 'sm:col-span-2')}>
      <div className="flex items-center justify-between gap-2">
        <span className={clsx('grid size-9 place-items-center rounded-lg', t.chip)}>{a.icon}</span>
        <span className={clsx('rounded-md px-2 py-0.5 text-[11.5px] font-medium', t.chip)}>{t.label}</span>
      </div>
      <div className="mt-3 flex items-end gap-3">
        <span className="text-[30px] leading-none font-semibold tracking-tight tabular-nums">{a.n}</span>
        <span className="pb-0.5 text-[14px] leading-snug font-medium text-zinc-900">{a.title}</span>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="text-[12.5px] text-zinc-500">{a.detail}</span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-zinc-500 group-hover:text-zinc-900">
          Open <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

function Glance({ icon, label, value, sub, to }: { icon: ReactNode; label: string; value: ReactNode; sub?: string; to: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50">
      <span className="text-zinc-500">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-zinc-800">{label}</span>
        {sub && <span className="block text-[12px] text-zinc-500">{sub}</span>}
      </span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
    </Link>
  );
}

function Shortcut({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <Link to={to} className="tile flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] font-medium text-zinc-800 hover:border-zinc-300">
      <span className="text-zinc-500">{icon}</span>
      <span className="flex-1">{label}</span>
      <ArrowRight className="size-4 text-zinc-300" />
    </Link>
  );
}
