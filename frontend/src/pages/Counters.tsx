import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { History, KeyRound, RefreshCw, ShieldOff, TimerReset, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Badge, Button, Card, ConfirmDialog, Empty, Field, Input, Loading, Modal, Notice, PageHeader, SecretReveal, Select, StatusPill, Tabs, Textarea, useToast, PasswordChoice, emptyPassword, passwordProblems, type PasswordValue,
} from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, relTime, toLocalInput } from '../lib/format';

export default function Counters() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'counters' | 'resets') ?? 'counters';
  const resets = useQuery({ queryKey: ['resets'], queryFn: () => api.get<any[]>('/credential-resets') });
  const pending = resets.data?.filter((r) => r.status === 'PENDING').length ?? 0;
  const [issue, setIssue] = useState(params.get('new') === '1');
  return (
    <>
      <PageHeader eyebrow="Administration" title="Temporary Counters"
        description="Counter logins are temporary, need no email address, and expire automatically. Their assignments, counts and activity stay in the record after expiry."
        actions={can('counter.issue') && <Button icon={<UserPlus className="size-4" />} onClick={() => setIssue(true)}>Issue Counter login</Button>} />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ key: 'counters', label: 'Counters' }, { key: 'resets', label: 'Password resets', count: pending }]} />
      {tab === 'counters' ? <CounterList /> : <Resets rows={resets.data} loading={resets.isLoading} />}
      <IssueModal open={issue} onClose={() => setIssue(false)} />
    </>
  );
}

function CounterList() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['counters'], queryFn: () => api.get<any[]>('/counters') });
  const [extend, setExtend] = useState<any>(null);
  const [revoke, setRevoke] = useState<any>(null);
  const [reset, setReset] = useState<any>(null);
  const [hist, setHist] = useState<any>(null);
  const doRevoke = useMutation({ mutationFn: (id: number) => api.post(`/counters/${id}/revoke`), onSuccess: () => { toast.ok('Login revoked'); qc.invalidateQueries({ queryKey: ['counters'] }); setRevoke(null); }, onError: (e) => toast.err(e) });
  return (
    <Card padded={false}>
      {isLoading ? <Loading /> : !data?.length ? <Empty icon={<KeyRound className="size-5" />} title="No Counters yet" /> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Counter</th><th>Login validity</th><th className="num">Open</th><th className="num">Assignments</th><th className="num">Counts</th><th>Last sign-in</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((c) => {
                const soon = c.status === 'ACTIVE' && new Date(c.validUntil).getTime() - Date.now() < 2 * 3600_000;
                return (
                  <tr key={c.id} className={clsx(c.status !== 'ACTIVE' && 'text-zinc-500')}>
                    <td><div className="mono font-semibold">{c.username}</div><div className="text-xs text-zinc-500">{c.fullName}{c.phone ? ` · ${c.phone}` : ''}</div></td>
                    <td className="text-[13px]">
                      {c.validFrom ? <>{fmtDateTime(c.validFrom)} → {fmtDateTime(c.validUntil)}</> : '—'}
                      {c.status === 'ACTIVE' && <div className={clsx('text-xs', soon ? 'font-medium text-amber-700' : 'text-zinc-400')}>expires {relTime(c.validUntil)}</div>}
                    </td>
                    <td className="num">{c.openAssignments || '—'}</td>
                    <td className="num">{c.totalAssignments}</td>
                    <td className="num">{c.countsSubmitted}</td>
                    <td className="text-[13px]">{c.lastLoginAt ? relTime(c.lastLoginAt) : 'Never'}</td>
                    <td><StatusPill status={c.status} />{c.pendingResets > 0 && <Badge tone="warning" className="ml-1">reset pending</Badge>}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" title="History" icon={<History className="size-4" />} onClick={() => setHist(c)} />
                        {can('counter.issue') && <Button size="sm" variant="ghost" title={c.status === 'ACTIVE' ? 'Extend validity' : 'Re-issue login'} icon={<TimerReset className="size-4" />} onClick={() => setExtend(c)} />}
                        {(can('counter.reset.request') || can('counter.reset.authorize')) && <Button size="sm" variant="ghost" title="Password reset" icon={<RefreshCw className="size-4" />} onClick={() => setReset(c)} />}
                        {can('counter.issue') && c.status === 'ACTIVE' && <Button size="sm" variant="ghost" title="Revoke" icon={<ShieldOff className="size-4 text-red-600" />} onClick={() => setRevoke(c)} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ExtendModal c={extend} onClose={() => setExtend(null)} />
      <ResetModal c={reset} onClose={() => setReset(null)} />
      <HistoryModal c={hist} onClose={() => setHist(null)} />
      <ConfirmDialog open={!!revoke} onClose={() => setRevoke(null)} danger title={`Revoke ${revoke?.username}?`} confirmLabel="Revoke login"
        description="The Counter can no longer sign in. Their history is kept. Counters with active or scheduled work cannot be revoked." loading={doRevoke.isPending} onConfirm={() => doRevoke.mutate(revoke.id)} />
    </Card>
  );
}

function IssueModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [result, setResult] = useState<any>(null);
  const [pw, setPw] = useState<PasswordValue>(emptyPassword);
  useEffect(() => {
    if (open) { setFullName(''); setUsername(''); setPhone(''); setResult(null); setPw(emptyPassword()); setFrom(toLocalInput(new Date())); const d = new Date(); d.setHours(18, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); setUntil(toLocalInput(d)); }
  }, [open]);
  const m = useMutation({
    mutationFn: () => api.post('/counters', { fullName, username: username || undefined, phone: phone || undefined, password: pw.mode === 'set' ? pw.password : undefined, validFrom: new Date(from).toISOString(), validUntil: new Date(until).toISOString() }),
    onSuccess: (r: any) => { qc.invalidateQueries({ queryKey: ['counters'] }); if (r.temporaryPassword) { setResult(r); toast.ok('Counter login issued'); } else { toast.ok(`Counter login ${r.username} issued`, 'They can sign in with the password you set.'); onClose(); } },
    onError: (e) => toast.err(e),
  });
  return (
    <Modal open={open} onClose={onClose} title="Issue temporary Counter login"
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={fullName.trim().length < 2 || passwordProblems(pw).length > 0} onClick={() => m.mutate()}>Issue login</Button></>}>
      {result ? <SecretReveal username={result.username} password={result.temporaryPassword} /> : (
        <div className="space-y-3">
          <Field label="Full name"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Person doing the counting" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Username" hint="Optional — generated if left blank"><Input value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
            <Field label="Phone (optional)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valid from"><Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Valid until"><Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
          </div>
          <div className="border-t border-line pt-3"><PasswordChoice value={pw} onChange={setPw} /></div>
          <Notice>No email address is needed. Sign-in is blocked outside this window; maximum 31 days.</Notice>
        </div>
      )}
    </Modal>
  );
}

function ExtendModal({ c, onClose }: { c: any; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  useEffect(() => { if (c) { setFrom(toLocalInput(new Date())); setUntil(toLocalInput(new Date(Math.max(Date.now(), new Date(c.validUntil ?? 0).getTime()) + 8 * 3600_000))); } }, [c]);
  const m = useMutation({
    mutationFn: () => api.post(`/counters/${c.id}/credentials`, { validFrom: new Date(from).toISOString(), validUntil: new Date(until).toISOString() }),
    onSuccess: () => { toast.ok(`${c.username} login updated`); qc.invalidateQueries({ queryKey: ['counters'] }); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!c) return null;
  return (
    <Modal open onClose={onClose} size="sm" title={c.status === 'ACTIVE' ? `Extend ${c.username}` : `Re-issue ${c.username}`}
      description={c.status === 'ACTIVE' ? 'Replace the validity window. The previous window is kept in history.' : 'Re-activates the same account so history stays linked. The password is unchanged — reset it if needed.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valid from"><Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Valid until"><Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function ResetModal({ c, onClose }: { c: any; onClose: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<any>(null);
  useEffect(() => { setReason(''); setResult(null); }, [c]);
  const direct = can('counter.reset.authorize');
  const m = useMutation({
    mutationFn: () => (direct ? api.post(`/counters/${c.id}/reset-password`, { reason }) : api.post('/credential-resets', { counterId: c.id, reason })),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ['resets'] });
      qc.invalidateQueries({ queryKey: ['counters'] });
      if (direct) setResult(r);
      else { toast.ok('Reset requested', 'A Finance Manager or the Head must authorize it.'); onClose(); }
    },
    onError: (e) => toast.err(e),
  });
  if (!c) return null;
  return (
    <Modal open onClose={onClose} size="sm" title={direct ? `Reset password · ${c.username}` : `Request password reset · ${c.username}`}
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>{direct ? 'Reset now' : 'Send request'}</Button></>}>
      {result ? <SecretReveal username={result.username} password={result.temporaryPassword} /> : (
        <>
          <p className="text-sm text-zinc-600">{direct ? 'As an authorizer you can reset directly. This is recorded as a self-authorized reset.' : 'Your request goes to the Finance Manager or Head for authorization.'}</p>
          <Field label="Reason" className="mt-3"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Counter forgot password" /></Field>
        </>
      )}
    </Modal>
  );
}

function Resets({ rows, loading }: { rows?: any[]; loading: boolean }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [result, setResult] = useState<any>(null);
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: string }) => api.post(`/credential-resets/${id}/decide`, { decision }),
    onSuccess: (r: any) => { qc.invalidateQueries({ queryKey: ['resets'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); if (r.temporaryPassword) setResult(r); else toast.ok('Request rejected'); },
    onError: (e) => toast.err(e),
  });
  return (
    <Card padded={false}>
      {loading ? <Loading /> : !rows?.length ? <Empty icon={<RefreshCw className="size-5" />} title="No reset requests" /> : (
        <table className="tbl">
          <thead><tr><th>Counter</th><th>Reason</th><th>Requested</th><th>Status</th><th>Authorized</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><span className="mono font-semibold">{r.counterUsername}</span><div className="text-xs text-zinc-500">{r.counterName}</div></td>
                <td className="max-w-[280px] text-[13px]">{r.reason}</td>
                <td className="text-[13px]">{r.requestedBy}<div className="text-xs text-zinc-400">{fmtDateTime(r.requestedAt)}</div></td>
                <td><StatusPill status={r.status} /></td>
                <td className="text-[13px]">{r.authorizedBy ?? '—'}<div className="text-xs text-zinc-400">{r.authorizedAt ? fmtDateTime(r.authorizedAt) : ''}</div></td>
                <td>
                  {r.status === 'PENDING' && can('counter.reset.authorize') && (r.requestedById === user!.id
                    ? <span className="text-xs text-zinc-400">Needs another authorizer</span>
                    : <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: r.id, decision: 'REJECTED' })}>Reject</Button>
                        <Button size="sm" onClick={() => decide.mutate({ id: r.id, decision: 'APPROVED' })} loading={decide.isPending}>Authorize</Button>
                      </div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={!!result} onClose={() => setResult(null)} title="Reset authorized" size="sm" footer={<Button onClick={() => setResult(null)}>Done</Button>}>
        {result && <SecretReveal username={result.username} password={result.temporaryPassword} />}
      </Modal>
    </Card>
  );
}

function HistoryModal({ c, onClose }: { c: any; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['counter-history', c?.id], queryFn: () => api.get<any>(`/counters/${c.id}/history`), enabled: !!c });
  const [sel, setSel] = useState('assignments');
  if (!c) return null;
  return (
    <Modal open onClose={onClose} size="lg" title={`${c.username} — history`} description={`${c.fullName} · retained for audit after the login expires`}>
      <div className="mb-3 flex gap-2"><Select className="w-auto" value={sel} onChange={(e) => setSel(e.target.value)}><option value="assignments">Assignments</option><option value="credentials">Login windows</option><option value="resets">Password resets</option></Select></div>
      {isLoading ? <Loading /> : (
        <table className="tbl">
          {sel === 'assignments' && <><thead><tr><th>Code</th><th>Session</th><th className="num">Items</th><th>Window</th><th>Status</th></tr></thead>
            <tbody>{data.assignments.map((a: any) => <tr key={a.id}><td className="mono">{a.code}</td><td className="mono">{a.sessionCode}</td><td className="num">{a.items}</td><td className="text-[13px]">{fmtDateTime(a.startAt)} → {fmtDateTime(a.deadlineAt)}</td><td><StatusPill status={a.status} /></td></tr>)}</tbody></>}
          {sel === 'credentials' && <><thead><tr><th>Valid from</th><th>Valid until</th><th>Issued by</th><th>Status</th></tr></thead>
            <tbody>{data.credentials.map((x: any) => <tr key={x.id}><td>{fmtDateTime(x.validFrom)}</td><td>{fmtDateTime(x.validUntil)}</td><td>{x.issuedBy}</td><td><StatusPill status={x.status} /></td></tr>)}</tbody></>}
          {sel === 'resets' && <><thead><tr><th>Requested</th><th>Reason</th><th>Authorized by</th><th>Status</th></tr></thead>
            <tbody>{data.resets.map((x: any) => <tr key={x.id}><td>{fmtDateTime(x.requestedAt)}<div className="text-xs text-zinc-400">{x.requestedBy}</div></td><td>{x.reason}</td><td>{x.authorizedBy ?? '—'}</td><td><StatusPill status={x.status} /></td></tr>)}</tbody></>}
        </table>
      )}
    </Modal>
  );
}
