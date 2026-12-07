import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlarmClock, Bell, CheckCheck, ClipboardList, KeyRound, Scale } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Empty, Loading, PageHeader, Segmented } from '../components/ui';
import { api } from '../lib/api';
import { fmtDateTime, relTime } from '../lib/format';

type Cat = 'all' | 'assignments' | 'overdue' | 'issues' | 'security' | 'system';
const CATEGORY: Record<string, Exclude<Cat, 'all'>> = {
  ASSIGNMENT_ACTIVE: 'assignments', ASSIGNMENT_SCHEDULED: 'assignments', ASSIGNMENT_UPDATED: 'assignments', ASSIGNMENT_CANCELLED: 'assignments',
  SESSION_ASSIGNED: 'assignments', COUNT_SUBMITTED: 'assignments',
  ASSIGNMENT_OVERDUE: 'overdue', DEADLINE_REMINDER: 'overdue',
  RECOUNT_REQUESTED: 'issues', APPROVAL_REQUIRED: 'issues', APPROVAL_DECIDED: 'issues',
  RESET_REQUEST: 'security', RESET_DECIDED: 'security',
};
const catOf = (type: string) => CATEGORY[type] ?? 'system';
const ICON: Record<Exclude<Cat, 'all'>, [ReactNode, string]> = {
  assignments: [<ClipboardList key="a" className="size-4" />, 'bg-blue-50 text-blue-700'],
  overdue: [<AlarmClock key="o" className="size-4" />, 'bg-red-50 text-red-700'],
  issues: [<Scale key="i" className="size-4" />, 'bg-amber-50 text-amber-700'],
  security: [<KeyRound key="s" className="size-4" />, 'bg-violet-50 text-violet-700'],
  system: [<Bell key="y" className="size-4" />, 'bg-zinc-100 text-zinc-600'],
};
const LABEL: Record<Exclude<Cat, 'all'>, string> = { assignments: 'Assignment', overdue: 'Deadline', issues: 'Issue', security: 'Security', system: 'System' };

export default function Notifications() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [cat, setCat] = useState<Cat>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ rows: any[]; unread: number }>('/notifications'), refetchInterval: 30_000 });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const readOne = useMutation({ mutationFn: (id: number) => api.post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const rows = data?.rows ?? [];
  const count = (c: Cat) => rows.filter((n) => c === 'all' || catOf(n.type) === c).length;
  const shown = rows.filter((n) => (cat === 'all' || catOf(n.type) === cat) && (!unreadOnly || !n.readAt));

  return (
    <>
      <PageHeader eyebrow="Overview" title="Notifications" description="Assignments, deadlines, issues and security events that concern you. The 50 most recent are shown."
        actions={<Button variant="secondary" icon={<CheckCheck className="size-4" />} disabled={!data?.unread} onClick={() => readAll.mutate()}>Mark all as read</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented value={cat} onChange={setCat} options={[
          { key: 'all', label: 'All', count: count('all') },
          { key: 'assignments', label: 'Assignments', count: count('assignments') },
          { key: 'overdue', label: 'Deadlines', count: count('overdue') },
          { key: 'issues', label: 'Issues', count: count('issues') },
          { key: 'security', label: 'Security', count: count('security') },
          { key: 'system', label: 'System', count: count('system') },
        ]} />
        <label className="flex items-center gap-2 text-[13px] text-zinc-600">
          <input type="checkbox" className="size-4 accent-ink-900" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unread only ({data?.unread ?? 0})
        </label>
      </div>
      <Card padded={false}>
        {isLoading ? <Loading /> : !shown.length ? <Empty icon={<Bell className="size-5" />} title="No notifications here" /> : (
          <ul className="divide-y divide-zinc-100">
            {shown.map((n) => {
              const c = catOf(n.type);
              return (
                <li key={n.id}>
                  <button onClick={() => { if (!n.readAt) readOne.mutate(n.id); if (n.link) nav(n.link); }}
                    className={clsx('flex w-full items-start gap-3.5 px-4 py-3.5 text-left hover:bg-zinc-50', !n.readAt && 'bg-brand-50/30')}>
                    <span className={clsx('grid size-9 shrink-0 place-items-center rounded-lg', ICON[c][1])}>{ICON[c][0]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium text-zinc-900">{n.title}</span>
                        {!n.readAt && <span className="rounded-md bg-brand-500 px-1.5 text-[10.5px] font-semibold text-white">New</span>}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-zinc-600">{n.message}</span>
                      <span className="mt-1 block text-[11.5px] text-zinc-400">{LABEL[c]} · {fmtDateTime(n.createdAt)} · {relTime(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
