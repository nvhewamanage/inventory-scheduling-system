import clsx from 'clsx';
import {
  AlarmClock, ArrowRight, BookOpenCheck, CheckCircle2, ClipboardList, Inbox, RotateCcw, Scale, Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CountTrend, Donut, ITEM_SEGMENTS } from '../../components/charts';
import { Badge, Button, Card, Empty, PageHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, pct } from '../../lib/format';

const I = 'size-4';
const say = (n: number, one: string, many: string) => `${fmtNum(n)} ${n === 1 ? one : many}`;

/**
 * Accountant dashboard. Their five jobs in the order they come up, each with a button,
 * then the lists waiting to be divided, then two small charts.
 */
export default function AccountantDashboard({ d }: { d: any }) {
  const { user } = useAuth();
  const k = d.kpis;
  const mine = d.sessions.filter((s: any) => s.accountantId === user!.id);
  const toDivide = mine.filter((s: any) => s.unassigned > 0);
  const itemsToDivide = toDivide.reduce((n: number, s: any) => n + s.unassigned, 0);

  const steps: Step[] = [
    {
      icon: <Inbox className={I} />, title: 'Divide new lists among Counters',
      waiting: itemsToDivide, text: itemsToDivide ? `${say(toDivide.length, 'list', 'lists')} with ${say(itemsToDivide, 'material', 'materials')} not yet given to a Counter` : 'Every list sent to you is divided',
      action: 'Divide', to: toDivide.length === 1 ? `/sessions/${toDivide[0].id}?tab=assignments` : '/sessions',
    },
    {
      icon: <AlarmClock className={I} />, title: 'Follow the Counters',
      waiting: k.overdueAssignments, urgent: k.overdueAssignments > 0,
      text: k.overdueAssignments ? `${say(k.overdueAssignments, 'assignment is', 'assignments are')} past the deadline — extend or reassign` : `${say(k.activeAssignments, 'Counter is', 'Counters are')} counting now · ${fmtNum(k.scheduledAssignments)} scheduled`,
      action: 'Open', to: k.overdueAssignments ? '/assignments?status=OVERDUE' : '/assignments',
    },
    {
      icon: <BookOpenCheck className={I} />, title: 'Check submitted counts',
      waiting: k.awaitingVerification, text: k.awaitingVerification ? `${say(k.awaitingVerification, 'count matches', 'counts match')} the book balance and ${k.awaitingVerification === 1 ? 'needs' : 'need'} your confirmation` : 'No counts are waiting to be checked',
      action: 'Check', to: '/review',
    },
    {
      icon: <RotateCcw className={I} />, title: 'Give recounts to another Counter',
      waiting: k.pendingRecounts, text: k.pendingRecounts ? `${say(k.pendingRecounts, 'recount is', 'recounts are')} waiting for a Counter` : 'No recounts are waiting',
      action: 'Assign', to: '/assignments?tab=recounts',
    },
    {
      icon: <Scale className={I} />, title: 'Settle discrepancies',
      waiting: k.openDiscrepancies, urgent: k.openDiscrepancies > 0,
      text: k.openDiscrepancies ? `${say(k.openDiscrepancies, 'difference', 'differences')} from the book · ${fmtMoney(k.openDiscrepancyValue, true)} value affected` : 'No open differences',
      action: 'Settle', to: '/discrepancies',
    },
  ];
  const open = steps.filter((s) => s.waiting > 0).length;

  const scope = mine.length ? mine : d.sessions;
  const status = ITEM_SEGMENTS.map((s) => ({ key: s.key, label: s.label, color: s.color, value: scope.reduce((sum: number, x: any) => sum + (x[s.key] ?? 0), 0) }));

  return (
    <>
      <PageHeader title="Dashboard"
        description={open ? `You have ${say(open, 'thing', 'things')} to do. Work from top to bottom.` : 'You are up to date. Nothing is waiting for you.'}
        actions={<>
          <Link to="/review"><Button variant="secondary" icon={<BookOpenCheck className={I} />}>Check counts</Button></Link>
          <Link to="/sessions"><Button icon={<ClipboardList className={I} />}>My stock counts</Button></Link>
        </>} />

      <div className="grid gap-5 xl:grid-cols-5">
        {/* the accountant's job, in order */}
        <Card title="Your next steps" subtitle="In the order the work happens" className="xl:col-span-3" padded={false}>
          <ol className="divide-y divide-zinc-100">
            {steps.map((s, i) => {
              const done = s.waiting === 0;
              return (
                <li key={s.title}>
                  <Link to={s.to} className="group flex items-center gap-4 px-5 py-3.5 hover:bg-zinc-50">
                    <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full text-[13px] font-semibold',
                      done ? 'bg-emerald-50 text-emerald-600' : s.urgent ? 'bg-red-50 text-red-700' : 'bg-brand-50 text-brand-700')}>
                      {done ? <CheckCircle2 className="size-[18px]" /> : i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[14.5px] font-semibold text-zinc-900">
                        {s.title}
                        {!done && <span className={clsx('rounded-full px-2 text-[11.5px] leading-5 font-semibold tabular-nums', s.urgent ? 'bg-red-600 text-white' : 'bg-brand-600 text-white')}>{fmtNum(s.waiting)}</span>}
                      </span>
                      <span className={clsx('block text-[13px]', done ? 'text-zinc-400' : 'text-zinc-600')}>{s.text}</span>
                    </span>
                    {!done && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-3 py-1.5 text-[13px] font-medium text-zinc-700 group-hover:border-zinc-300 group-hover:text-zinc-900">
                        {s.action} <ArrowRight className="size-3.5" />
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ol>
        </Card>

        {/* lists the Finance Manager sent */}
        <Card title="Lists sent to you" subtitle="Divide each one among Counters" className="xl:col-span-2" padded={false}
          actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">All stock counts</Link>}>
          {!toDivide.length ? (
            <div className="flex items-center gap-4 px-5 py-6">
              <span className="grid size-11 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-6" /></span>
              <div><div className="text-[15px] font-semibold">All lists are divided</div><p className="text-[13px] text-zinc-500">New lists appear here when a Finance Manager sends one.</p></div>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {toDivide.map((s: any) => (
                <li key={s.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium">{s.name}</div>
                    <div className="mt-0.5 text-[12.5px] text-zinc-500">
                      <span className="mono">{s.code}</span> · {s.locationCode} · <b className="text-zinc-700">{fmtNum(s.unassigned)}</b> materials{s.createdBy ? ` · from ${s.createdBy}` : ''}
                    </div>
                    {s.scheduledStartAt && <div className="text-[12px] text-zinc-400">Counting starts {fmtDateTime(s.scheduledStartAt)}</div>}
                  </div>
                  <Link to={`/sessions/${s.id}?tab=assignments`}><Button size="sm" variant="accent" icon={<Users className="size-3.5" />}>Divide</Button></Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Card title="Count activity" subtitle="Counts submitted per day, last 14 days" className="xl:col-span-3">
          <CountTrend data={d.trend} />
        </Card>
        <Card title="Where your counts stand" subtitle={mine.length ? 'Items in the stock counts you are responsible for' : 'Items in all open stock counts'} className="xl:col-span-2">
          {status.every((s) => !s.value)
            ? <div className="grid h-[184px] place-items-center rounded-xl border border-dashed border-zinc-200 bg-white text-[13px] text-zinc-500">No open stock counts</div>
            : <Donut data={status} centerLabel="items" size={156} />}
        </Card>
      </div>

      <Card title="Your stock counts" subtitle="How far each one has come" className="mt-5" padded={false}
        actions={<Link to="/sessions" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">All stock counts</Link>}>
        {!scope.length ? <Empty icon={<ClipboardList className="size-5" />} title="No open stock counts" /> : (
          <ul className="divide-y divide-zinc-100">
            {scope.map((s: any) => {
              const p = pct(s.done, s.total);
              return (
                <li key={s.id}>
                  <Link to={`/sessions/${s.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-zinc-50">
                    <div className="w-[38%] min-w-0">
                      <div className="truncate text-[14px] font-medium">{s.name}</div>
                      <div className="text-[12px] text-zinc-500"><span className="mono">{s.code}</span> · {s.locationCode}</div>
                    </div>
                    <div className="flex-1">
                      <div className="h-2 overflow-hidden rounded-full bg-zinc-200/70"><div className="h-full rounded-full bg-[var(--color-status-good)]" style={{ width: `${p}%` }} /></div>
                      <div className="mt-1 text-[12px] text-zinc-500">{fmtNum(s.done)} of {fmtNum(s.total)} finished{s.unassigned ? ` · ${fmtNum(s.unassigned)} not divided yet` : ''}</div>
                    </div>
                    <div className="w-12 text-right text-[14px] font-semibold tabular-nums">{p}%</div>
                    {s.unassigned > 0 && <Badge tone="warning">To divide</Badge>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

interface Step { icon: ReactNode; title: string; waiting: number; urgent?: boolean; text: string; action: string; to: string }
