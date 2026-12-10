import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlarmClock, ArrowRight, BookOpenCheck, CheckCircle2, ClipboardList, KeyRound, MapPinOff, Plus, RotateCcw, Scale, Stamp, Timer, UserPlus, Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CountTrend, Donut, HBars, ITEM_SEGMENTS } from '../../components/charts';
import { Button, Card, Empty, PageHeader, Stat } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtMoney, fmtNum, pct, relTime } from '../../lib/format';

const I = 'size-4';
const say = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Dashboard for the System Administrator and the Finance Manager: main figures, four charts and a
 * list of things that need attention. The staff figures need user.manage, so the Finance Manager
 * sees counting figures in those spots instead.
 */
export default function AdminDashboard({ d }: { d: any }) {
  const k = d.kpis;
  const { can } = useAuth();
  const admin = can('user.manage');
  const users = useQuery({ queryKey: ['users', 'dashboard'], queryFn: () => api.get<any[]>('/users'), enabled: admin });
  const counters = useQuery({ queryKey: ['counters'], queryFn: () => api.get<any[]>('/counters') });

  const staff = (users.data ?? []).filter((u) => u.status === 'ACTIVE');
  const unscoped = staff.filter((u) => ['BRANCH_MANAGER', 'STOCK_MANAGER'].includes(u.roleCode) && !u.locationIds.length);
  const activeCounters = (counters.data ?? []).filter((c) => c.status === 'ACTIVE');
  const expiring = activeCounters.filter((c) => c.validUntil && new Date(c.validUntil).getTime() - Date.now() < 24 * 3600_000);

  // item status across all open stock counts (donut)
  const status = ITEM_SEGMENTS.map((s) => ({ key: s.key, label: s.label, color: s.color, value: d.sessions.reduce((sum: number, x: any) => sum + (x[s.key] ?? 0), 0) }));

  // finalised % per branch with an open count (bars)
  const byBranch = new Map<string, { label: string; total: number; done: number; n: number }>();
  d.sessions.forEach((s: any) => {
    const b = byBranch.get(s.locationCode) ?? { label: s.locationName, total: 0, done: 0, n: 0 };
    b.total += s.total; b.done += s.done; b.n += 1;
    byBranch.set(s.locationCode, b);
  });
  const progressRows = [...byBranch.entries()].map(([code, b]) => ({
    key: code, label: b.label || code, sub: `${b.n} open count${b.n > 1 ? 's' : ''}`, value: pct(b.done, b.total),
    detail: `${fmtNum(b.done)} of ${fmtNum(b.total)} items finished`,
  })).sort((a, b) => b.value - a.value);

  // people by role (bars)
  const roles = new Map<string, number>();
  staff.forEach((u) => roles.set(u.roleName, (roles.get(u.roleName) ?? 0) + 1));
  const roleRows = [
    ...[...roles.entries()].map(([label, value]) => ({ key: label, label: label.replace(' (System Administrator)', ''), value, detail: `${value} active account${value === 1 ? '' : 's'}` })),
    { key: 'counters', label: 'Counter logins', value: activeCounters.length, detail: `${activeCounters.length} active temporary login${activeCounters.length === 1 ? '' : 's'}` },
  ].sort((a, b) => b.value - a.value);

  // finalised % per open stock count (bars; shown instead of staff figures for the Finance Manager)
  const countRows = d.sessions.map((s: any) => ({
    key: s.code, label: s.name, sub: `${s.code} · ${s.locationCode}`, value: pct(s.done, s.total),
    detail: `${fmtNum(s.done)} of ${fmtNum(s.total)} items finished`,
  })).sort((a: any, b: any) => a.value - b.value).slice(0, 8);

  const attention: Attention[] = [
    { n: k.overdueAssignments, urgent: true, icon: <AlarmClock className={I} />, text: say(k.overdueAssignments, 'counting assignment is past its deadline', 'counting assignments are past their deadline'), action: 'Review', to: '/assignments?status=OVERDUE' },
    { n: k.openDiscrepancies, urgent: true, icon: <Scale className={I} />, text: say(k.openDiscrepancies, 'count difference is not yet resolved', 'count differences are not yet resolved'), action: 'View', to: '/discrepancies' },
    { n: k.pendingResets, icon: <KeyRound className={I} />, text: say(k.pendingResets, 'Counter password reset is waiting for your approval', 'Counter password resets are waiting for your approval'), action: 'Approve', to: admin ? '/security' : '/counters?tab=resets' },
    { n: admin ? unscoped.length : 0, icon: <MapPinOff className={I} />, text: say(unscoped.length, "manager has no branch assigned, so they can't see any data", "managers have no branch assigned, so they can't see any data"), action: 'Fix', to: '/users?tab=access' },
    { n: k.pendingApprovals, icon: <Stamp className={I} />, text: say(k.pendingApprovals, 'stock adjustment is waiting for a Branch Manager', 'stock adjustments are waiting for a Branch Manager'), action: 'View', to: '/approvals' },
    { n: k.pendingRecounts, icon: <RotateCcw className={I} />, text: say(k.pendingRecounts, 'recount is waiting for a Counter', 'recounts are waiting for a Counter'), action: 'View', to: '/assignments?tab=recounts' },
    { n: expiring.length, icon: <Timer className={I} />, text: say(expiring.length, 'Counter login expires within 24 hours', 'Counter logins expire within 24 hours'), action: 'Extend', to: '/counters' },
    { n: k.awaitingVerification, icon: <BookOpenCheck className={I} />, text: admin ? say(k.awaitingVerification, 'count is waiting to be confirmed by Finance', 'counts are waiting to be confirmed by Finance') : say(k.awaitingVerification, 'submitted count is waiting to be confirmed', 'submitted counts are waiting to be confirmed'), action: admin ? 'View' : 'Review', to: '/review' },
  ].filter((a) => a.n > 0);

  return (
    <>
      <PageHeader title="Dashboard" description={admin ? 'Stock counting and system administration across CPSTL at a glance.' : 'Stock counting across CPSTL at a glance.'}
        actions={<>
          {admin
            ? <Link to="/users?new=1"><Button variant="secondary" icon={<UserPlus className={I} />}>Add staff member</Button></Link>
            : <Link to="/counters?new=1"><Button variant="secondary" icon={<KeyRound className={I} />}>Give a Counter a login</Button></Link>}
          <Link to="/sessions?new=1"><Button icon={<Plus className={I} />}>New stock count</Button></Link>
        </>} />

      {/* key figures */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Open stock counts" value={k.openSessions} sub={`${k.activeAssignments} assignment${k.activeAssignments === 1 ? '' : 's'} counting now`} icon={<ClipboardList className={I} />} to="/sessions" />
        <Stat label="Open discrepancies" value={k.openDiscrepancies} sub={`${fmtMoney(k.openDiscrepancyValue, true)} value affected`} icon={<Scale className={I} />} to="/discrepancies"
          chip={k.openDiscrepancies ? 'Urgent' : undefined} tone={k.openDiscrepancies ? 'critical' : 'good'} />
        {admin
          ? <Stat label="Staff members" value={users.data ? staff.length : '…'} sub={users.data ? `${users.data.length} accounts in total` : undefined} icon={<Users className={I} />} to="/users" />
          : <Stat label="Counts to confirm" value={k.awaitingVerification} sub="Submitted by Counters, waiting for review" icon={<BookOpenCheck className={I} />} to="/review"
              chip={k.awaitingVerification ? 'To do' : undefined} tone={k.awaitingVerification ? 'warning' : 'good'} />}
        <Stat label="Active Counter logins" value={counters.data ? activeCounters.length : '…'} sub={expiring.length ? `${expiring.length} expire within 24 hours` : 'None expiring soon'} icon={<KeyRound className={I} />} to="/counters"
          chip={expiring.length ? 'Expiring' : undefined} tone={expiring.length ? 'warning' : 'default'} />
      </div>

      {/* charts */}
      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Card title="Count activity" subtitle="Counts submitted per day, last 14 days" className="xl:col-span-3">
          <CountTrend data={d.trend} />
        </Card>
        <Card title="Item status" subtitle="All items in open stock counts" className="xl:col-span-2">
          {status.every((s) => !s.value) ? <EmptyChart text="No open stock counts" /> : <Donut data={status} centerLabel="items in open counts" size={156} />}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card title="Progress by branch" subtitle="Share of items finished in open stock counts"
          actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Stock counts</Link>}>
          <HBars rows={progressRows} max={100} format={(v) => `${v}%`} color="var(--color-status-good)" empty="No branch has an open stock count" />
        </Card>
        {admin ? (
          <Card title="People with access" subtitle="Active accounts by role"
            actions={<Link to="/users" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Staff accounts</Link>}>
            {users.isLoading ? <EmptyChart text="Loading…" /> : <HBars rows={roleRows} />}
          </Card>
        ) : (
          <Card title="Open stock counts" subtitle="Share of items finished, least finished first"
            actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Stock counts</Link>}>
            <HBars rows={countRows} max={100} format={(v) => `${v}%`} color="var(--color-status-good)" empty="No open stock counts" />
          </Card>
        )}
      </div>

      {/* what needs attention */}
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Needs your attention" className="xl:col-span-2" padded={false}>
          {!attention.length ? (
            <div className="flex items-center gap-4 bg-white px-5 py-6">
              <span className="grid size-11 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-6" /></span>
              <div><div className="text-[15px] font-semibold">Everything is in order</div><p className="text-[13px] text-zinc-500">Nothing is waiting for you right now.</p></div>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {attention.map((a) => (
                <li key={a.to + a.text}>
                  <Link to={a.to} className="group flex items-center gap-3.5 px-4 py-3 hover:bg-zinc-50">
                    <span className={clsx('grid size-8 shrink-0 place-items-center rounded-lg', a.urgent ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700')}>{a.icon}</span>
                    <span className="min-w-0 flex-1 text-[14px] text-zinc-800">
                      {a.urgent && <span className="mr-2 rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">Urgent</span>}
                      {a.text}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-3 py-1 text-[13px] font-medium text-zinc-700 group-hover:border-zinc-300 group-hover:text-zinc-900">
                      {a.action} <ArrowRight className="size-3.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Latest activity" padded={false}
          actions={<Link to="/audit" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Activity log</Link>}>
          {!d.recentActivity.length ? <Empty title="No activity yet" /> : (
            <ul className="divide-y divide-zinc-100">
              {d.recentActivity.slice(0, 6).map((a: any) => (
                <li key={a.id} className="px-4 py-2.5">
                  <div className="text-[13px] text-zinc-800">{a.summary}</div>
                  <div className="text-[11.5px] text-zinc-400">{a.username === 'system' || !a.username ? 'Automatic' : a.username} · {relTime(a.loggedAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

interface Attention { n: number; urgent?: boolean; icon: ReactNode; text: string; action: string; to: string }

function EmptyChart({ text }: { text: string }) {
  return <div className="grid h-[184px] place-items-center rounded-xl border border-dashed border-zinc-200 bg-white text-[13px] text-zinc-500">{text}</div>;
}
