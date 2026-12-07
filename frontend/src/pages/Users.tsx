import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Eye, KeyRound, Pencil, Power, ShieldCheck, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Badge, Button, Card, ConfirmDialog, DetailList, Drawer, Empty, Field, Input, Loading, Modal, Notice, PageHeader, Pager, SearchInput, SecretReveal, Segmented,
  Select, StatusPill, Tabs, useToast, PasswordChoice, emptyPassword, passwordProblems, type PasswordValue,
} from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, initials, relTime } from '../lib/format';

type Tab = 'users' | 'roles' | 'access';
const COMPANY_WIDE = ['HEAD', 'FINANCE_MANAGER', 'ACCOUNTANT'];

export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'users';
  return (
    <>
      <PageHeader eyebrow="Administration" title="Users & roles" description="Staff accounts, what each role may do, and which branches each person can access. Counters are managed under Counters." />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t })} tabs={[
        { key: 'users', label: 'Staff accounts' },
        { key: 'roles', label: 'Roles & permissions' },
        { key: 'access', label: 'Access by branch' },
      ]} />
      {tab === 'users' && <UserList openNew={params.get('new') === '1'} />}
      {tab === 'roles' && <RoleMatrix />}
      {tab === 'access' && <AccessByBranch />}
    </>
  );
}

const PAGE = 20;

function UserList({ openNew }: { openNew: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [locationId, setLocationId] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<any>(openNew ? {} : null);
  const [view, setView] = useState<any>(null);
  const [reset, setReset] = useState<any>(null);
  const [toggle, setToggle] = useState<any>(null);
  const [pw, setPw] = useState<any>(null);
  const users = useQuery({ queryKey: ['users', q, role], queryFn: () => api.get<any[]>(`/users${qs({ q, role })}`) });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any>('/roles') });
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const locName = (id: number) => locations.data?.find((l) => l.id === id)?.code ?? id;
  useEffect(() => setPage(1), [q, role, status, locationId]);

  const all = users.data ?? [];
  const rows = all.filter((u) => (!status || u.status === status) && (!locationId || u.locationIds.includes(Number(locationId)) || (COMPANY_WIDE.includes(u.roleCode) && !u.locationIds.length)));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);

  const doReset = useMutation({ mutationFn: (u: any) => api.post(`/users/${u.id}/reset-password`), onSuccess: (r: any, u) => { setPw({ username: u.username, password: r.temporaryPassword }); setReset(null); }, onError: (e) => toast.err(e) });
  const doToggle = useMutation({
    mutationFn: (u: any) => api.put(`/users/${u.id}`, {
      username: u.username, fullName: u.fullName, roleCode: u.roleCode, designation: u.designation, phone: u.phone, email: u.email ?? '',
      locationIds: u.locationIds, status: u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE',
    }),
    onSuccess: (_r, u) => { toast.ok(u.status === 'ACTIVE' ? `${u.username} deactivated` : `${u.username} activated`); qc.invalidateQueries({ queryKey: ['users'] }); setToggle(null); setView(null); },
    onError: (e) => toast.err(e),
  });

  const scope = (u: any) => (COMPANY_WIDE.includes(u.roleCode) && !u.locationIds.length
    ? <span className="text-zinc-500">All locations</span>
    : u.locationIds.map(locName).join(', ') || <span className="font-medium text-amber-700">None assigned</span>);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput className="w-60" value={q} onChange={setQ} placeholder="Search name or username" />
        <Select className="w-auto" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {roles.data?.roles.filter((r: any) => r.code !== 'COUNTER').map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}
        </Select>
        <Select className="w-auto" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">All branches</option>
          {locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
        </Select>
        <Segmented value={status} onChange={setStatus} options={[
          { key: '', label: 'All', count: all.length },
          { key: 'ACTIVE', label: 'Active', count: all.filter((u) => u.status === 'ACTIVE').length },
          { key: 'DISABLED', label: 'Deactivated', count: all.filter((u) => u.status === 'DISABLED').length },
        ]} />
        <div className="flex-1" />
        <Button icon={<UserPlus className="size-4" />} onClick={() => setEdit({})}>Add user</Button>
      </div>
      <Card padded={false}>
        {users.isLoading ? <Loading /> : !rows.length ? <Empty title="No users match these filters" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>User</th><th>Role</th><th>Branch access</th><th>Last sign-in</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="cursor-pointer" onClick={() => setView(u)}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-100 text-[12px] font-semibold text-zinc-600">{initials(u.fullName)}</span>
                        <div className="min-w-0"><div className="font-medium">{u.fullName}</div><div className="mono text-xs text-zinc-500">{u.username}{u.designation ? ` · ${u.designation}` : ''}</div></div>
                      </div>
                    </td>
                    <td><Badge tone={u.roleCode === 'HEAD' ? 'violet' : 'info'}>{u.roleName}</Badge></td>
                    <td className="text-[13px]">{scope(u)}</td>
                    <td className="text-[13px]">{u.lastLoginAt ? relTime(u.lastLoginAt) : <span className="text-zinc-400">Never</span>}</td>
                    <td><StatusPill status={u.status} label={u.status === 'DISABLED' ? 'Deactivated' : undefined} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} title="View details" aria-label="View details" onClick={() => setView(u)} />
                        <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} title="Edit" aria-label="Edit" onClick={() => setEdit(u)} />
                        <Button size="sm" variant="ghost" icon={<KeyRound className="size-4" />} title="Reset password" aria-label="Reset password" onClick={() => setReset(u)} />
                        {u.id !== me!.id && <Button size="sm" variant="ghost" icon={<Power className={clsx('size-4', u.status === 'ACTIVE' ? 'text-red-600' : 'text-emerald-600')} />} title={u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'} aria-label={u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'} onClick={() => setToggle(u)} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line"><Pager page={page} pageSize={PAGE} total={rows.length} onPage={setPage} /></div>
      </Card>

      <UserDrawer u={view} onClose={() => setView(null)} scope={view ? scope(view) : null} isMe={view?.id === me!.id}
        onEdit={() => { setEdit(view); setView(null); }} onReset={() => setReset(view)} onToggle={() => setToggle(view)} />
      <UserModal u={edit} onClose={() => setEdit(null)} roles={roles.data?.roles ?? []} locations={locations.data ?? []} />
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} title={`Reset password for ${reset?.username}?`} confirmLabel="Reset password" loading={doReset.isPending}
        description="A temporary password is generated. The user must choose a new one the next time they sign in." onConfirm={() => doReset.mutate(reset)} />
      <ConfirmDialog open={!!toggle} onClose={() => setToggle(null)} danger={toggle?.status === 'ACTIVE'} loading={doToggle.isPending}
        title={toggle?.status === 'ACTIVE' ? `Deactivate ${toggle?.fullName}?` : `Activate ${toggle?.fullName}?`}
        confirmLabel={toggle?.status === 'ACTIVE' ? 'Deactivate account' : 'Activate account'}
        description={toggle?.status === 'ACTIVE' ? 'They will be signed out and can no longer sign in. Their history stays in the audit trail.' : 'They will be able to sign in again with their current password.'}
        onConfirm={() => doToggle.mutate(toggle)} />
      <Modal open={!!pw} onClose={() => setPw(null)} title="Temporary password" size="sm" footer={<Button onClick={() => setPw(null)}>Done</Button>}>{pw && <SecretReveal username={pw.username} password={pw.password} />}</Modal>
    </>
  );
}

function UserDrawer({ u, onClose, scope, isMe, onEdit, onReset, onToggle }: {
  u: any; onClose: () => void; scope: React.ReactNode; isMe: boolean; onEdit: () => void; onReset: () => void; onToggle: () => void;
}) {
  const activity = useQuery({ queryKey: ['audit', 'user', u?.username], queryFn: () => api.get<any>(`/audit${qs({ username: u.username, pageSize: 15 })}`), enabled: !!u });
  if (!u) return null;
  return (
    <Drawer open onClose={onClose} title={u.fullName} subtitle={<span className="flex items-center gap-2"><span className="mono">{u.username}</span><StatusPill status={u.status} label={u.status === 'DISABLED' ? 'Deactivated' : undefined} /></span>}
      footer={<>
        {!isMe && <Button variant="secondary" icon={<Power className="size-4" />} onClick={onToggle}>{u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</Button>}
        <Button variant="secondary" icon={<KeyRound className="size-4" />} onClick={onReset}>Reset password</Button>
        <Button icon={<Pencil className="size-4" />} onClick={onEdit}>Edit details</Button>
      </>}>
      <h4 className="mb-3 text-sm font-semibold">Account</h4>
      <DetailList rows={[
        ['Role', u.roleName],
        ['Designation', u.designation || '—'],
        ['Branch access', scope],
        ['Phone', u.phone || '—'],
        ['Email', u.email || '—'],
        ['Last sign-in', u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'],
        ['Created', fmtDateTime(u.createdAt)],
      ]} />
      <h4 className="mt-7 mb-3 text-sm font-semibold">Recent activity</h4>
      {activity.isLoading ? <Loading /> : !activity.data?.rows.length ? <p className="text-sm text-zinc-500">No recorded activity yet.</p> : (
        <ol className="relative space-y-3 border-l-2 border-zinc-100 pl-4">
          {activity.data.rows.map((a: any) => (
            <li key={a.id} className="relative">
              <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-zinc-300" />
              <div className="text-[13px] text-zinc-800">{a.summary}</div>
              <div className="text-[11.5px] text-zinc-400">{fmtDateTime(a.loggedAt)}</div>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

function AccessByBranch() {
  const users = useQuery({ queryKey: ['users', '', ''], queryFn: () => api.get<any[]>('/users') });
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  if (users.isLoading || locations.isLoading) return <Loading />;
  const active = (users.data ?? []).filter((u) => u.status === 'ACTIVE');
  const wide = active.filter((u) => COMPANY_WIDE.includes(u.roleCode) && !u.locationIds.length);
  const names = (list: any[]) => list.length ? list.map((u) => u.fullName).join(', ') : <span className="text-zinc-400">—</span>;
  return (
    <>
      <div className="mb-4">
        <Notice icon={<ShieldCheck className="size-4" />}>
          <b>{wide.length}</b> Finance and administration users can access every location: {wide.map((u) => u.fullName).join(', ')}.
          Branch and Stock Managers only see the branches assigned to them.
        </Notice>
      </div>
      <Card padded={false}>
        <table className="tbl">
          <thead><tr><th>Branch / depot</th><th>Branch Managers</th><th>Stock Managers</th><th>Other assigned users</th></tr></thead>
          <tbody>
            {locations.data!.map((l) => {
              const here = active.filter((u) => u.locationIds.includes(l.id));
              const bm = here.filter((u) => u.roleCode === 'BRANCH_MANAGER');
              return (
                <tr key={l.id}>
                  <td><div className="flex items-center gap-2"><span className="mono font-semibold">{l.code}</span><Badge tone={l.type === 'DEPOT' ? 'violet' : 'info'}>{l.type.toLowerCase()}</Badge></div><div className="text-[13px] text-zinc-500">{l.name}</div></td>
                  <td className="text-[13px]">{bm.length ? names(bm) : l.status === 'ACTIVE' ? <span className="font-medium text-amber-700">No Branch Manager — adjustments can't be approved</span> : names([])}</td>
                  <td className="text-[13px]">{names(here.filter((u) => u.roleCode === 'STOCK_MANAGER'))}</td>
                  <td className="text-[13px]">{names(here.filter((u) => !['BRANCH_MANAGER', 'STOCK_MANAGER'].includes(u.roleCode)))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <p className="mt-3 text-[12.5px] text-zinc-500">Change a person's branch access from Staff accounts → Edit.</p>
    </>
  );
}

function UserModal({ u, onClose, roles, locations }: { u: any; onClose: () => void; roles: any[]; locations: any[] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState<any>({});
  const [created, setCreated] = useState<any>(null);
  const [pw, setPw] = useState<PasswordValue>(emptyPassword);
  const [mustChange, setMustChange] = useState(true);
  useEffect(() => { if (u) { setCreated(null); setPw(emptyPassword()); setMustChange(true); setF({ username: u.username ?? '', fullName: u.fullName ?? '', roleCode: u.roleCode ?? 'ACCOUNTANT', designation: u.designation ?? '', phone: u.phone ?? '', email: u.email ?? '', locationIds: u.locationIds ?? [], status: u.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE' }); } }, [u]);
  const role = roles.find((r) => r.code === f.roleCode);
  const scoped = role && !role.permissions.includes('scope.all');
  const m = useMutation({
    mutationFn: () => (u.id ? api.put(`/users/${u.id}`, f) : api.post('/users', { ...f, password: pw.mode === 'set' ? pw.password : undefined, mustChangePassword: mustChange })),
    onSuccess: (r: any) => { qc.invalidateQueries({ queryKey: ['users'] }); if (r.temporaryPassword) setCreated({ username: f.username, password: r.temporaryPassword }); else { toast.ok(u.id ? 'User saved' : 'User created', u.id ? undefined : 'They can sign in with the password you set.'); onClose(); } },
    onError: (e) => toast.err(e),
  });
  if (!u) return null;
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title={u.id ? `Edit ${u.username}` : 'Add staff user'}
      footer={created ? <Button onClick={onClose}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!u.id && passwordProblems(pw).length > 0} onClick={() => m.mutate()}>{u.id ? 'Save' : 'Create user'}</Button></>}>
      {created ? <SecretReveal username={created.username} password={created.password} /> : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Full name"><Input value={f.fullName} onChange={set('fullName')} /></Field>
          <Field label="Username"><Input value={f.username} onChange={set('username')} className="font-mono" /></Field>
          <Field label="Role"><Select value={f.roleCode} onChange={set('roleCode')}>{roles.filter((r) => r.code !== 'COUNTER').map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></Field>
          <Field label="Designation"><Input value={f.designation} onChange={set('designation')} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email (optional)"><Input value={f.email} onChange={set('email')} /></Field>
          <div className="col-span-2">
            <span className="label">Location scope</span>
            {!scoped ? <p className="text-[13px] text-zinc-500">This role has access to all locations.</p> : (
              <div className="flex flex-wrap gap-2">
                {locations.map((l) => (
                  <label key={l.id} className={clsx('flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm', f.locationIds.includes(l.id) ? 'border-brand-500 bg-brand-50' : 'border-zinc-200')}>
                    <input type="checkbox" className="accent-brand-600" checked={f.locationIds.includes(l.id)} onChange={(e) => setF((x: any) => ({ ...x, locationIds: e.target.checked ? [...x.locationIds, l.id] : x.locationIds.filter((i: number) => i !== l.id) }))} />
                    <span className="mono">{l.code}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
          {!u.id && (
            <div className="col-span-2 border-t border-line pt-4">
              <PasswordChoice value={pw} onChange={setPw}>
                <label className="flex items-center gap-2 text-[13px] text-zinc-700">
                  <input type="checkbox" className="size-4 accent-ink-900" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
                  Ask them to choose their own password at first sign-in
                </label>
              </PasswordChoice>
            </div>
          )}
          {u.id && <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="DISABLED">Disabled</option></Select></Field>}
        </div>
      )}
    </Modal>
  );
}

function RoleMatrix() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any>('/roles') });
  const [draft, setDraft] = useState<Record<number, Set<string>>>({});
  useEffect(() => { if (data) setDraft(Object.fromEntries(data.roles.map((r: any) => [r.id, new Set(r.permissions)]))); }, [data]);
  const modules = useMemo(() => {
    const m = new Map<string, any[]>();
    data?.permissions.forEach((p: any) => m.set(p.module, [...(m.get(p.module) ?? []), p]));
    return [...m.entries()];
  }, [data]);
  const dirty = data?.roles.filter((r: any) => { const d = draft[r.id]; return d && (d.size !== r.permissions.length || r.permissions.some((p: string) => !d.has(p))); }) ?? [];
  const save = useMutation({
    mutationFn: async () => { for (const r of dirty) await api.put(`/roles/${r.id}/permissions`, { permissions: [...draft[r.id]] }); },
    onSuccess: () => { toast.ok('Permissions saved', 'Changes apply at each user’s next request.'); qc.invalidateQueries({ queryKey: ['roles'] }); },
    onError: (e) => toast.err(e),
  });
  if (isLoading || !data) return <Loading />;
  const editable = can('role.manage');
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <Notice icon={<ShieldCheck className="size-4" />}>Changes apply immediately to everyone in the role and are recorded in the audit trail.</Notice>
        <div className="flex-1" />
        {editable && <Button disabled={!dirty.length} loading={save.isPending} onClick={() => save.mutate()}>Save {dirty.length ? `(${dirty.length} role${dirty.length > 1 ? 's' : ''})` : ''}</Button>}
      </div>
      <Card padded={false}>
        <div className="max-h-[70vh] overflow-auto scroll-thin">
          <table className="tbl">
            <thead><tr><th className="min-w-[260px]">Permission</th>{data.roles.map((r: any) => <th key={r.id} className="text-center">{r.name.replace(' (System Administrator)', '')}<div className="font-normal normal-case">{r.activeUsers} users</div></th>)}</tr></thead>
            <tbody>
              {modules.map(([mod, perms]) => [
                <tr key={mod}><td colSpan={data.roles.length + 1} className="!bg-zinc-50 !py-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{mod}</td></tr>,
                ...perms.map((p: any) => (
                  <tr key={p.code}>
                    <td><div className="text-[13px]">{p.description}</div></td>
                    {data.roles.map((r: any) => (
                      <td key={r.id} className="text-center">
                        <input type="checkbox" className="size-4 accent-brand-600" disabled={!editable || (r.code === 'COUNTER' && p.code !== 'count.submit')}
                          checked={draft[r.id]?.has(p.code) ?? false}
                          onChange={(e) => setDraft((d) => { const n = new Set(d[r.id]); if (e.target.checked) n.add(p.code); else n.delete(p.code); return { ...d, [r.id]: n }; })} />
                      </td>
                    ))}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
