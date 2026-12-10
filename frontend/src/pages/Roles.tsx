import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, Lock, RotateCcw, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, ConfirmDialog, Loading, Notice, PageHeader, Segmented, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type View = 'edit' | 'compare';

/** Plain descriptions shown to administrators. */
const ROLE_TEXT: Record<string, string> = {
  HEAD: 'System administrator: users, roles, branches and settings',
  FINANCE_MANAGER: 'Runs stock counts, Counters, recounts and discrepancies',
  ACCOUNTANT: 'Prepares stock counts, verifies counts and requests recounts',
  COUNTER: 'Temporary login that counts assigned materials',
  BRANCH_MANAGER: "Approves official stock adjustments and uploads material lists for their branch",
  STOCK_MANAGER: "Uploads each store's material list and keeps material records and Rack & Bin locations up to date",
};
const roleText = (r: any) => ROLE_TEXT[r.code] ?? r.description;

/** Permissions that can never change for a role (mirrors the server's safety rules). */
function lockReason(roleCode: string, perm: string): string | null {
  if (roleCode === 'HEAD' && (perm === 'user.manage' || perm === 'role.manage')) return 'Always on, so the system can never be locked out of administration';
  if (roleCode === 'COUNTER') return 'Counter logins are temporary and can only submit counts';
  return null;
}

export default function Roles() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View) || 'edit';
  const { data, isLoading } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any>('/roles') });
  const [draft, setDraft] = useState<Record<number, Set<string>>>({});
  const [roleId, setRoleId] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const editable = can('role.manage');

  useEffect(() => {
    if (!data) return;
    setDraft(Object.fromEntries(data.roles.map((r: any) => [r.id, new Set(r.permissions)])));
    setRoleId((id) => id ?? data.roles.find((r: any) => r.code === 'ACCOUNTANT')?.id ?? data.roles[0]?.id);
  }, [data]);

  const modules = useMemo(() => {
    const m = new Map<string, any[]>();
    data?.permissions.forEach((p: any) => m.set(p.module, [...(m.get(p.module) ?? []), p]));
    return [...m.entries()];
  }, [data]);

  const changesOf = (r: any) => {
    const d = draft[r.id];
    if (!d) return { added: [] as string[], removed: [] as string[] };
    return { added: [...d].filter((p) => !r.permissions.includes(p)), removed: r.permissions.filter((p: string) => !d.has(p)) as string[] };
  };
  const dirtyRoles = data?.roles.filter((r: any) => { const c = changesOf(r); return c.added.length + c.removed.length > 0; }) ?? [];

  const save = useMutation({
    mutationFn: async () => { for (const r of dirtyRoles) await api.put(`/roles/${r.id}/permissions`, { permissions: [...draft[r.id]] }); },
    onSuccess: () => { toast.ok('Permissions saved', 'They apply to everyone in the role straight away.'); setConfirm(false); qc.invalidateQueries({ queryKey: ['roles'] }); },
    onError: (e) => { toast.err(e, 'Could not save permissions'); setConfirm(false); },
  });
  const discard = () => data && setDraft(Object.fromEntries(data.roles.map((r: any) => [r.id, new Set(r.permissions)])));

  const toggle = (rid: number, perms: string[], on: boolean) =>
    setDraft((d) => { const n = new Set(d[rid]); perms.forEach((p) => (on ? n.add(p) : n.delete(p))); return { ...d, [rid]: n }; });

  if (isLoading || !data) return <Loading />;
  const role = data.roles.find((r: any) => r.id === roleId);
  const total = data.permissions.length;
  const describe = (code: string) => data.permissions.find((p: any) => p.code === code)?.description ?? code;

  return (
    <>
      <PageHeader eyebrow="People & access" title="Roles & permissions"
        description="Choose a role to see and change what everyone with that role can do."
        actions={<Segmented value={view} onChange={(v) => setParams({ view: v })} options={[{ key: 'edit', label: 'Edit a role' }, { key: 'compare', label: 'Compare all roles' }]} />} />

      {!editable && <div className="mb-4"><Notice>You can view permissions but not change them.</Notice></div>}

      {/* unsaved changes bar */}
      {dirtyRoles.length > 0 && (
        <div className="animate-in sticky top-[72px] z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900 shadow-sm">
          <span className="flex-1">
            Unsaved changes for <b>{dirtyRoles.map((r: any) => r.name.replace(' (System Administrator)', '')).join(', ')}</b>
          </span>
          <Button variant="secondary" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={discard}>Discard</Button>
          <Button size="sm" icon={<Check className="size-3.5" />} onClick={() => setConfirm(true)}>Save changes</Button>
        </div>
      )}

      {view === 'edit' ? (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          {/* role list */}
          <div className={clsx('space-y-2 self-start lg:sticky', dirtyRoles.length ? 'lg:top-[140px]' : 'lg:top-[88px]')}>
            {data.roles.map((r: any) => {
              const on = draft[r.id]?.size ?? r.permissions.length;
              const changed = dirtyRoles.some((x: any) => x.id === r.id);
              return (
                <button key={r.id} onClick={() => setRoleId(r.id)}
                  className={clsx('tile w-full p-3.5 text-left transition', roleId === r.id ? 'border-ink-900 ring-1 ring-ink-900' : 'hover:border-zinc-300')}>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-[14px] font-semibold text-zinc-900">{r.name.replace(' (System Administrator)', '')}</span>
                    {changed && <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">Edited</span>}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[12.5px] text-zinc-500">{roleText(r)}</div>
                  <div className="mt-2 flex items-center gap-3 text-[12px] text-zinc-500">
                    <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{r.activeUsers} {r.activeUsers === 1 ? 'person' : 'people'}</span>
                    <span>{on} of {total} permissions</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* permissions of the selected role */}
          {role && (
            <div className="min-w-0 space-y-4">
              <div className="tile flex flex-wrap items-center gap-3 p-4">
                <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><ShieldCheck className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-semibold">{role.name}</div>
                  <div className="text-[13px] text-zinc-500">{roleText(role)}</div>
                </div>
                <Link to={`/users?role=${role.code}`} className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">See the {role.activeUsers} {role.activeUsers === 1 ? 'person' : 'people'} →</Link>
              </div>

              {modules.map(([mod, perms]) => {
                const set = draft[role.id] ?? new Set<string>();
                const free = perms.filter((p: any) => !lockReason(role.code, p.code));
                const allOn = free.length > 0 && free.every((p: any) => set.has(p.code));
                return (
                  <Card key={mod} title={mod} padded={false}
                    actions={editable && free.length > 1 && (
                      <button onClick={() => toggle(role.id, free.map((p: any) => p.code), !allOn)} className="text-[12.5px] font-medium text-zinc-500 hover:text-zinc-900">
                        {allOn ? 'Turn all off' : 'Turn all on'}
                      </button>
                    )}>
                    <ul className="divide-y divide-zinc-100">
                      {perms.map((p: any) => {
                        const on = set.has(p.code);
                        const lock = lockReason(role.code, p.code);
                        const was = role.permissions.includes(p.code);
                        return (
                          <li key={p.code} className="flex items-center gap-4 px-4 py-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-[14px] text-zinc-900">{p.description}</div>
                              {lock ? <div className="mt-0.5 flex items-center gap-1 text-[12px] text-zinc-400"><Lock className="size-3" />{lock}</div>
                                : on !== was && <div className="mt-0.5 text-[12px] font-medium text-amber-700">{on ? 'Will be turned on' : 'Will be turned off'}</div>}
                            </div>
                            <Switch on={on} disabled={!editable || !!lock} label={p.description} onChange={(v) => toggle(role.id, [p.code], v)} />
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <CompareGrid data={data} modules={modules} draft={draft} editable={editable} toggle={toggle} />
      )}

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} loading={save.isPending} onConfirm={() => save.mutate()}
        title="Save permission changes?" confirmLabel="Save changes"
        description="These changes apply straight away to everyone with the role and are recorded in the activity log.">
        <div className="mt-4 max-h-64 space-y-3 overflow-y-auto scroll-thin">
          {dirtyRoles.map((r: any) => {
            const c = changesOf(r);
            return (
              <div key={r.id} className="rounded-lg border border-line p-3 text-[13px]">
                <div className="mb-1 font-semibold">{r.name.replace(' (System Administrator)', '')} <span className="font-normal text-zinc-500">· {r.activeUsers} {r.activeUsers === 1 ? 'person' : 'people'}</span></div>
                {c.added.map((p) => <div key={p} className="text-emerald-700">+ {describe(p)}</div>)}
                {c.removed.map((p) => <div key={p} className="text-red-700">− {describe(p)}</div>)}
              </div>
            );
          })}
        </div>
      </ConfirmDialog>
    </>
  );
}

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={clsx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50',
        on ? 'bg-ink-900' : 'bg-zinc-300')}>
      <span className={clsx('inline-block size-5 rounded-full bg-white shadow transition', on ? 'translate-x-[22px]' : 'translate-x-0.5')} />
    </button>
  );
}

/** Every role side by side (the full grid). */
function CompareGrid({ data, modules, draft, editable, toggle }: {
  data: any; modules: [string, any[]][]; draft: Record<number, Set<string>>; editable: boolean; toggle: (rid: number, perms: string[], on: boolean) => void;
}) {
  return (
    <Card padded={false}>
      <div className="max-h-[70vh] overflow-auto scroll-thin">
        <table className="tbl">
          <thead><tr><th className="min-w-[260px]">Permission</th>{data.roles.map((r: any) => <th key={r.id} className="text-center">{r.name.replace(' (System Administrator)', '')}<div className="font-normal">{r.activeUsers} {r.activeUsers === 1 ? 'person' : 'people'}</div></th>)}</tr></thead>
          <tbody>
            {modules.map(([mod, perms]) => [
              <tr key={mod}><td colSpan={data.roles.length + 1} className="!bg-zinc-50 !py-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{mod}</td></tr>,
              ...perms.map((p: any) => (
                <tr key={p.code}>
                  <td className="text-[13px]">{p.description}</td>
                  {data.roles.map((r: any) => {
                    const lock = lockReason(r.code, p.code);
                    return (
                      <td key={r.id} className="text-center">
                        <input type="checkbox" className="size-4 accent-ink-900" disabled={!editable || !!lock} title={lock ?? undefined}
                          aria-label={`${r.name}: ${p.description}`}
                          checked={draft[r.id]?.has(p.code) ?? false}
                          onChange={(e) => toggle(r.id, [p.code], e.target.checked)} />
                      </td>
                    );
                  })}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
