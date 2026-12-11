import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Building, ClipboardList, Info, KeyRound, Plug, Timer } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Button, Card, DetailList, Input, Loading, PageHeader, Select, StatusPill, useToast } from '../components/ui';
import { api } from '../lib/api';
import { fmtDateTime, fmtNum } from '../lib/format';

/** How each stored setting is presented. Keys not listed here appear under "Other". */
const META: Record<string, { group: string; label: string; help?: string; unit?: string }> = {
  organization_name: { group: 'general', label: 'Organization name', help: 'Printed in the header of every PDF document.' },
  max_count_attempts: { group: 'counting', label: 'Maximum count attempts', help: 'First count plus recounts allowed per item.' },
  variance_tolerance_pct: { group: 'counting', label: 'Variance tolerance', help: 'A count within this percentage of the book balance is treated as a match. 0 requires an exact match.', unit: '%' },
  close_requires_all_resolved: { group: 'counting', label: 'Require all items resolved before closing', help: 'A stock count can only close when every item is verified or adjusted.' },
  blind_count: { group: 'counting', label: 'Blind counting', help: 'Hide the book balance from Counters while they count.' },
  deadline_reminder_minutes: { group: 'assignments', label: 'Deadline reminder', help: 'Counters are reminded this long before an assignment is due.', unit: 'minutes' },
  counter_default_validity_hours: { group: 'credentials', label: 'Default Counter login validity', help: 'Used when a new Counter login is issued. The maximum is 31 days.', unit: 'hours' },
  default_password: { group: 'credentials', label: 'Default password', help: 'Every new account and every password reset starts with this password. Staff must change it at first sign-in. At least 8 characters with a letter and a number.' },
};

const GROUPS: { key: string; title: string; subtitle: string; icon: ReactNode }[] = [
  { key: 'general', title: 'General', subtitle: 'Organization details used on documents', icon: <Building className="size-4" /> },
  { key: 'counting', title: 'Stock counts & recounts', subtitle: 'Rules applied while counting and reviewing', icon: <ClipboardList className="size-4" /> },
  { key: 'assignments', title: 'Assignments', subtitle: 'Counter schedules and deadlines', icon: <Timer className="size-4" /> },
  { key: 'credentials', title: 'Passwords & logins', subtitle: 'Default password and Counter login accounts', icon: <KeyRound className="size-4" /> },
];

export default function Settings() {
  const { data, isLoading } = useQuery({ queryKey: ['config'], queryFn: () => api.get<any[]>('/config') });
  const [active, setActive] = useState('general');
  const sections = [...GROUPS.map((g) => ({ key: g.key, title: g.title })), { key: 'sap', title: 'SAP integration' }, { key: 'system', title: 'System information' }];
  const goto = (k: string) => { setActive(k); document.getElementById(`settings-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <>
      <PageHeader eyebrow="Administration" title="Settings" description="Business rules for counting, assignments and credentials. Every change is recorded in the audit trail." />
      {isLoading ? <Loading /> : (
        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <nav className="hidden lg:block">
            <div className="sticky top-24 space-y-0.5">
              {sections.map((s) => (
                <button key={s.key} onClick={() => goto(s.key)}
                  className={clsx('block w-full rounded-lg px-3 py-2 text-left text-[13.5px]', active === s.key ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-600 hover:bg-zinc-50')}>
                  {s.title}
                </button>
              ))}
            </div>
          </nav>
          <div className="min-w-0 space-y-5">
            {GROUPS.map((g) => {
              const items = (data ?? []).filter((c) => (META[c.key]?.group ?? 'general') === g.key);
              if (!items.length) return null;
              return (
                <div key={g.key} id={`settings-${g.key}`} className="scroll-mt-24">
                  <Card title={g.title} subtitle={g.subtitle} icon={g.icon} padded={false}>
                    <div className="divide-y divide-zinc-100">{items.map((c) => <Row key={c.key} c={c} />)}</div>
                  </Card>
                </div>
              );
            })}
            <div id="settings-sap" className="scroll-mt-24"><SapCard /></div>
            <div id="settings-system" className="scroll-mt-24"><SystemInfo /></div>
          </div>
        </div>
      )}
    </>
  );
}

function Row({ c }: { c: any }) {
  const toast = useToast();
  const qc = useQueryClient();
  const meta = META[c.key];
  const [v, setV] = useState(c.value);
  useEffect(() => setV(c.value), [c.value]);
  const m = useMutation({ mutationFn: () => api.put(`/config/${c.key}`, { value: String(v) }), onSuccess: () => { toast.ok('Setting saved'); qc.invalidateQueries({ queryKey: ['config'] }); }, onError: (e) => toast.err(e) });
  return (
    <div className="flex flex-wrap items-center gap-4 px-4 py-4">
      <div className="min-w-[240px] flex-1">
        <div className="text-sm font-medium text-zinc-900">{meta?.label ?? c.description}</div>
        <div className="text-[13px] text-zinc-500">{meta?.help ?? c.description}</div>
        <div className="mt-0.5 text-[11.5px] text-zinc-400">Last changed {fmtDateTime(c.updatedAt)}{c.updatedBy ? ` by ${c.updatedBy}` : ''}</div>
      </div>
      <div className="flex w-72 items-center gap-2">
        {c.type === 'BOOL' ? (
          <Select value={v} onChange={(e) => setV(e.target.value)}><option value="true">On</option><option value="false">Off</option></Select>
        ) : c.key === 'max_count_attempts' ? (
          <Select value={v} onChange={(e) => setV(e.target.value)}><option value="2">2 attempts</option><option value="3">3 attempts</option></Select>
        ) : (
          <Input value={v} onChange={(e) => setV(e.target.value)} type={c.type === 'STRING' ? 'text' : 'number'} />
        )}
        {meta?.unit && <span className="shrink-0 text-[13px] text-zinc-500">{meta.unit}</span>}
      </div>
      <Button variant="secondary" disabled={v === c.value} loading={m.isPending} onClick={() => m.mutate()}>Save</Button>
    </div>
  );
}

function SapCard() {
  return (
    <Card title="SAP integration" subtitle="Connection to CPSTL's enterprise system" icon={<Plug className="size-4" />}
      actions={<Badge>Not connected</Badge>}>
      <div className="rounded-xl border border-line bg-white p-4 text-[13.5px] text-zinc-700">
        <p>Material lists and book balances are currently brought in through <b>Excel import</b> on the Material list page, using the CPSTL material-sheet layout.</p>
        <p className="mt-2 text-zinc-500">A direct SAP connection will be configured here once the interface, data synchronization method and access arrangements are agreed with CPSTL IT.</p>
      </div>
    </Card>
  );
}

function SystemInfo() {
  const health = useQuery({ queryKey: ['health'], queryFn: () => fetch('/api/health').then((r) => (r.ok ? r.json() : Promise.reject(new Error('offline')))), refetchInterval: 60_000, retry: false });
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<any>('/dashboard/summary') });
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const k = summary.data?.kpis;
  return (
    <Card title="System information" icon={<Info className="size-4" />}>
      <div className="rounded-xl border border-line bg-white p-4">
        <DetailList rows={[
          ['Application', 'CPSTL Inventory Management System'],
          ['Server status', health.isLoading ? 'Checking…' : health.isError ? <StatusPill tone="critical" label="Unreachable" /> : <StatusPill tone="good" label="Online" />],
          ['Server time', health.data?.time ? fmtDateTime(health.data.time) : '—'],
          ['Locations', locations.data ? (() => { const d = locations.data.filter((l) => l.type === 'DEPOT').length; return `${locations.data.length} (${d} depot${d === 1 ? '' : 's'})`; })() : '—'],
          ['Stock records', k ? fmtNum(k.stockRecords) : '—'],
          ['Open stock counts', k ? k.openSessions : '—'],
          ['Background jobs', 'Assignment activation, reminders, overdue checks and credential expiry run every 30 seconds'],
        ]} />
      </div>
    </Card>
  );
}
