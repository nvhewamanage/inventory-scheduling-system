import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Lock, ShieldAlert, ShieldCheck, Timer, UserX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Empty, Loading, Modal, PageHeader, SecretReveal, Stat, StatusPill, useToast } from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, relTime } from '../lib/format';

const I = 'size-4';

export default function Security() {
  const { user, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [secret, setSecret] = useState<any>(null);
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000).toISOString().slice(0, 10);
  const resets = useQuery({ queryKey: ['resets'], queryFn: () => api.get<any[]>('/credential-resets') });
  const counters = useQuery({ queryKey: ['counters'], queryFn: () => api.get<any[]>('/counters') });
  const users = useQuery({ queryKey: ['users', 'security'], queryFn: () => api.get<any[]>('/users') });
  const failed = useQuery({ queryKey: ['audit', 'failed', weekAgo], queryFn: () => api.get<any>(`/audit${qs({ action: 'LOGIN_FAILED', from: weekAgo, pageSize: 50 })}`) });
  const config = useQuery({ queryKey: ['config'], queryFn: () => api.get<any[]>('/config') });
  const validityHours = config.data?.find((c) => c.key === 'counter_default_validity_hours')?.value ?? '—';

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: string }) => api.post(`/credential-resets/${id}/decide`, { decision }),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ['resets'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (r.temporaryPassword) setSecret(r); else toast.ok('Reset request rejected');
    },
    onError: (e) => toast.err(e),
  });

  const pending = (resets.data ?? []).filter((r) => r.status === 'PENDING');
  const active = (counters.data ?? []).filter((c) => c.status === 'ACTIVE');
  const expiring = active.filter((c) => new Date(c.validUntil).getTime() - Date.now() < 24 * 3600_000);
  const staff = users.data ?? [];
  const deactivated = staff.filter((u) => u.status !== 'ACTIVE');
  const neverSignedIn = staff.filter((u) => u.status === 'ACTIVE' && !u.lastLoginAt);
  const unscoped = staff.filter((u) => ['BRANCH_MANAGER', 'STOCK_MANAGER'].includes(u.roleCode) && u.status === 'ACTIVE' && !u.locationIds.length);
  const failedRows: any[] = failed.data?.rows ?? [];

  return (
    <>
      <PageHeader eyebrow="Administration" title="Security & credentials" description="Password reset requests, temporary credential expiry, sign-in problems and account access in one place." />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Reset requests" value={pending.length} sub="Awaiting authorization" icon={<KeyRound className={I} />} />
        <Stat label="Failed sign-ins" value={failed.data?.total ?? '…'} sub="Last 7 days" icon={<ShieldAlert className={I} />} />
        <Stat label="Counter logins expiring" value={expiring.length} sub="Within 24 hours" icon={<Timer className={I} />} to="/counters" />
        <Stat label="Deactivated staff" value={deactivated.length} sub="Cannot sign in" icon={<UserX className={I} />} to="/users" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Password reset requests" subtitle="Counter resets requested by Accountants" className="xl:col-span-2" padded={false}
          actions={<Link to="/counters?tab=resets" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Full history</Link>}>
          {resets.isLoading ? <Loading /> : !pending.length ? <Empty icon={<ShieldCheck className="size-5 text-emerald-600" />} title="No requests waiting" /> : (
            <table className="tbl">
              <thead><tr><th>Counter</th><th>Reason</th><th>Requested by</th><th className="text-right">Decision</th></tr></thead>
              <tbody>
                {pending.map((r) => (
                  <tr key={r.id}>
                    <td><div className="mono font-semibold">{r.counterUsername}</div><div className="text-xs text-zinc-500">{r.counterName}</div></td>
                    <td className="max-w-[260px] text-[13px]">{r.reason}</td>
                    <td className="text-[13px]">{r.requestedBy}<div className="text-xs text-zinc-400">{relTime(r.requestedAt)}</div></td>
                    <td className="text-right">
                      {!can('counter.reset.authorize') ? <span className="text-xs text-zinc-400">Needs Finance Manager or Head</span>
                        : r.requestedById === user!.id ? <span className="text-xs text-zinc-400">Needs another authorizer</span>
                        : <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: r.id, decision: 'REJECTED' })}>Reject</Button>
                            <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'APPROVED' })}>Authorize</Button>
                          </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Security rules in force" icon={<Lock className={I} />}>
          <ul className="space-y-2.5 text-[13px] text-zinc-700">
            <li>Passwords need at least 8 characters with a letter and a number.</li>
            <li>Sign-in is paused for 10 minutes after 6 failed attempts.</li>
            <li>Staff sessions last up to 10 hours.</li>
            <li>Counter logins default to {validityHours} hours and can never exceed 31 days.</li>
            <li>A Counter reset requested by an Accountant must be authorized by a Finance Manager or the Head.</li>
            <li>Every sign-in, reset and access change is written to the audit trail.</li>
          </ul>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card title="Temporary credential expiry" subtitle="Active Counter logins, soonest first" padded={false}
          actions={<Link to="/counters" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Manage Counters</Link>}>
          {counters.isLoading ? <Loading /> : !active.length ? <Empty title="No active Counter logins" /> : (
            <table className="tbl">
              <thead><tr><th>Counter</th><th>Valid until</th><th className="num">Open work</th></tr></thead>
              <tbody>
                {[...active].sort((a, b) => new Date(a.validUntil).getTime() - new Date(b.validUntil).getTime()).slice(0, 8).map((c) => {
                  const soon = new Date(c.validUntil).getTime() - Date.now() < 24 * 3600_000;
                  return (
                    <tr key={c.id}>
                      <td><span className="mono font-semibold">{c.username}</span><div className="text-xs text-zinc-500">{c.fullName}</div></td>
                      <td className="text-[13px]">{fmtDateTime(c.validUntil)}<div className={soon ? 'text-xs font-medium text-amber-700' : 'text-xs text-zinc-400'}>expires {relTime(c.validUntil)}</div></td>
                      <td className="num">{c.openAssignments || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Failed sign-in attempts" subtitle="Last 7 days" padded={false}
          actions={<Link to="/audit" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Audit trail</Link>}>
          {failed.isLoading ? <Loading /> : !failedRows.length ? <Empty icon={<ShieldCheck className="size-5 text-emerald-600" />} title="No failed sign-ins" /> : (
            <table className="tbl">
              <thead><tr><th>When</th><th>Attempt</th><th>From</th></tr></thead>
              <tbody>
                {failedRows.slice(0, 8).map((a) => (
                  <tr key={a.id}>
                    <td className="text-[13px] whitespace-nowrap">{fmtDateTime(a.loggedAt)}</td>
                    <td className="text-[13px]">{a.summary}</td>
                    <td className="mono text-xs text-zinc-500">{a.ip?.replace('::ffff:', '') ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card title="Accounts needing attention" subtitle="Access that may need a follow-up" className="mt-5" padded={false}
        actions={<Link to="/users" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">Staff accounts</Link>}>
        {users.isLoading ? <Loading /> : !(deactivated.length + neverSignedIn.length + unscoped.length) ? <Empty icon={<ShieldCheck className="size-5 text-emerald-600" />} title="Nothing to follow up" /> : (
          <table className="tbl">
            <thead><tr><th>User</th><th>Role</th><th>Issue</th><th>Status</th></tr></thead>
            <tbody>
              {[
                ...unscoped.map((u) => ({ u, issue: 'No branch assigned — sees no data' })),
                ...neverSignedIn.map((u) => ({ u, issue: 'Has never signed in' })),
                ...deactivated.map((u) => ({ u, issue: 'Account deactivated' })),
              ].map(({ u, issue }, i) => (
                <tr key={`${u.id}-${i}`}>
                  <td><div className="font-medium">{u.fullName}</div><div className="mono text-xs text-zinc-500">{u.username}</div></td>
                  <td className="text-[13px]">{u.roleName}</td>
                  <td className="text-[13px]">{issue}</td>
                  <td><StatusPill status={u.status} label={u.status === 'DISABLED' ? 'Deactivated' : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={!!secret} onClose={() => setSecret(null)} title="Reset authorized" size="sm" footer={<Button onClick={() => setSecret(null)}>Done</Button>}>
        {secret && <SecretReveal username={secret.username} password={secret.temporaryPassword} />}
      </Modal>
    </>
  );
}
