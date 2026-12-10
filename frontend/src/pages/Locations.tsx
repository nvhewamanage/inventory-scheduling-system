import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Building2, ChevronRight, Landmark, Pencil, Plus, Warehouse } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, PageHeader, SearchInput, Select, StatusPill, Tabs, useToast } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate, fmtMoney, fmtNum } from '../lib/format';

type Tab = 'structure' | 'branches' | 'depots' | 'stores';

export default function Locations() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'structure';
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const stores = useQuery({ queryKey: ['stores', 'all'], queryFn: () => api.get<any[]>('/stores') });
  const [loc, setLoc] = useState<any>(params.get('new') === 'location' ? {} : null);
  const [store, setStore] = useState<any>(null);
  const all = locations.data ?? [];
  const branches = all.filter((l) => l.type !== 'DEPOT');
  const depots = all.filter((l) => l.type === 'DEPOT');
  const storesOf = (id: number) => (stores.data ?? []).filter((s) => s.locationId === id);

  return (
    <>
      <PageHeader eyebrow="Organisation" title="Branches & stores"
        description="Branches, plants and depots together with their stores. New depots can be onboarded at any time."
        actions={<>
          <Button variant="secondary" icon={<Warehouse className="size-4" />} onClick={() => setStore({})}>Add store</Button>
          <Button icon={<Plus className="size-4" />} onClick={() => setLoc({ type: tab === 'depots' ? 'DEPOT' : undefined })}>{tab === 'depots' ? 'Add depot' : 'Add location'}</Button>
        </>} />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t })} tabs={[
        { key: 'structure', label: 'Structure' },
        { key: 'branches', label: 'Branches & plants', count: branches.length },
        { key: 'depots', label: 'Depots', count: depots.length },
        { key: 'stores', label: 'Stores', count: stores.data?.length },
      ]} />
      {locations.isLoading || stores.isLoading ? <Loading /> : (
        <>
          {tab === 'structure' && (
            <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
              <Card title="CPSTL organization" subtitle="Each location and the stores counted under it" padded={false}>
                <div className="p-2">
                  <TreeGroup title="Branches & plants" icon={<Building2 className="size-4" />} items={branches} storesOf={storesOf} onEdit={setLoc} onEditStore={setStore} />
                  <TreeGroup title="Depots" icon={<Landmark className="size-4" />} items={depots} storesOf={storesOf} onEdit={setLoc} onEditStore={setStore}
                    empty="No depots yet. Add them as they are onboarded." />
                </div>
              </Card>
              <div className="space-y-4">
                <Card title="Summary">
                  <dl className="space-y-2.5 text-[13.5px]">
                    {[
                      ['Branches & plants', branches.length],
                      ['Depots', depots.length],
                      ['Depots onboarding', depots.filter((d) => d.status === 'ONBOARDING').length],
                      ['Stores', stores.data?.length ?? 0],
                      ['Stock records', fmtNum(all.reduce((s, l) => s + Number(l.recordCount), 0))],
                    ].map(([k, v]) => <div key={k as string} className="flex justify-between"><dt className="text-zinc-500">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
                  </dl>
                </Card>
                <Notice>Branch Managers and Stock Managers are linked to a location from Users & roles → Access by branch.</Notice>
              </div>
            </div>
          )}
          {(tab === 'branches' || tab === 'depots') && (
            <LocationTable rows={tab === 'branches' ? branches : depots} storesOf={storesOf} onEdit={setLoc}
              empty={tab === 'depots' ? 'No depots yet. Use “Add depot” when a depot is onboarded.' : 'No branches yet.'} />
          )}
          {tab === 'stores' && <StoreTable stores={stores.data ?? []} locations={all} onEdit={setStore} />}
        </>
      )}
      <LocationModal l={loc} onClose={() => setLoc(null)} />
      <StoreModal s={store} onClose={() => setStore(null)} locations={all} />
    </>
  );
}

function TreeGroup({ title, icon, items, storesOf, onEdit, onEditStore, empty }: {
  title: string; icon: React.ReactNode; items: any[]; storesOf: (id: number) => any[]; onEdit: (l: any) => void; onEditStore: (s: any) => void; empty?: string;
}) {
  const [openIds, setOpenIds] = useState<number[]>(() => items.map((i) => i.id));
  return (
    <div className="mb-2">
      <div className="flex items-center gap-2 px-3 py-2 text-[12.5px] font-semibold text-zinc-500">{icon}{title}<span className="font-normal">({items.length})</span></div>
      {!items.length && empty && <p className="px-3 pb-3 text-[13px] text-zinc-500">{empty}</p>}
      {items.map((l) => {
        const open = openIds.includes(l.id);
        const st = storesOf(l.id);
        return (
          <div key={l.id} className="mb-1 rounded-xl border border-line bg-white">
            <div className="flex items-center gap-3 px-3 py-2.5">
              <button onClick={() => setOpenIds((x) => (open ? x.filter((i) => i !== l.id) : [...x, l.id]))} className="rounded p-0.5 text-zinc-400 hover:text-zinc-700" aria-label={open ? 'Collapse' : 'Expand'}>
                <ChevronRight className={clsx('size-4 transition', open && 'rotate-90')} />
              </button>
              <span className="mono font-semibold">{l.code}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-zinc-700">{l.name}</span>
              {l.status !== 'ACTIVE' && <StatusPill status={l.status} />}
              <span className="hidden text-[12.5px] text-zinc-500 sm:inline">{st.length} store{st.length === 1 ? '' : 's'} · {fmtNum(l.recordCount)} records</span>
              <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(l)} aria-label={`Edit ${l.code}`} />
            </div>
            {open && (
              <div className="border-t border-zinc-100 px-3 py-2 pl-11">
                {!st.length ? <p className="py-1 text-[13px] text-zinc-500">No stores yet.</p> : st.map((s) => (
                  <button key={s.id} onClick={() => onEditStore(s)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-50">
                    <Warehouse className="size-4 text-zinc-400" />
                    <span className="mono w-14 text-[13px] font-semibold">{s.sloc}</span>
                    <span className="flex-1 text-[13px]">{s.name}</span>
                    <span className="text-[12px] text-zinc-500">{fmtNum(s.recordCount)} · {fmtMoney(s.bookValue, true)}</span>
                    {s.status !== 'ACTIVE' && <StatusPill status={s.status} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function LocationTable({ rows, storesOf, onEdit, empty }: { rows: any[]; storesOf: (id: number) => any[]; onEdit: (l: any) => void; empty: string }) {
  return (
    <Card padded={false}>
      {!rows.length ? <Empty icon={<Building2 className="size-5" />} title={empty} /> : (
        <table className="tbl">
          <thead><tr><th>Code</th><th>Name</th><th>Type</th><th className="num">Stores</th><th className="num">Stock records</th><th className="num">Open counts</th><th>Last closed count</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td className="mono font-semibold">{l.code}</td>
                <td>{l.name}{l.address && <div className="text-xs text-zinc-500">{l.address}</div>}</td>
                <td><Badge tone={l.type === 'DEPOT' ? 'violet' : 'info'}>{l.type.toLowerCase()}</Badge></td>
                <td className="num">{storesOf(l.id).length}</td>
                <td className="num">{fmtNum(l.recordCount)}</td>
                <td className="num">{l.openSessions || '—'}</td>
                <td className="text-[13px]">{l.lastClosedAt ? fmtDate(l.lastClosedAt) : '—'}</td>
                <td><StatusPill status={l.status} /></td>
                <td className="text-right"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(l)}>Edit</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function StoreTable({ stores, locations, onEdit }: { stores: any[]; locations: any[]; onEdit: (s: any) => void }) {
  const [q, setQ] = useState('');
  const [locationId, setLocationId] = useState('');
  const t = q.trim().toLowerCase();
  const rows = stores.filter((s) => (!locationId || s.locationId === Number(locationId)) && (!t || s.sloc.toLowerCase().includes(t) || s.name.toLowerCase().includes(t)));
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput className="w-60" value={q} onChange={setQ} placeholder="Search SLoc or store name" />
        <Select className="w-auto" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">All locations</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
        </Select>
      </div>
      <Card padded={false}>
        {!rows.length ? <Empty icon={<Warehouse className="size-5" />} title="No stores match" /> : (
          <table className="tbl">
            <thead><tr><th>SLoc</th><th>Store</th><th>Location</th><th className="num">Stock records</th><th className="num">Book value</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="mono font-semibold">{s.sloc}</td>
                  <td>{s.name}</td>
                  <td className="text-[13px]"><span className="mono">{s.plant}</span> · {s.locationName}</td>
                  <td className="num">{fmtNum(s.recordCount)}</td>
                  <td className="num">{fmtMoney(s.bookValue, true)}</td>
                  <td><StatusPill status={s.status} /></td>
                  <td className="text-right"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(s)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function LocationModal({ l, onClose }: { l: any; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState<any>({});
  useEffect(() => { if (l) setF({ locationCode: l.code ?? '', locationName: l.name ?? '', locationType: l.type ?? 'PLANT', address: l.address ?? '', status: l.status ?? (l.type === 'DEPOT' ? 'ONBOARDING' : 'ACTIVE') }); }, [l]);
  const m = useMutation({
    mutationFn: () => (l.id ? api.put(`/locations/${l.id}`, f) : api.post('/locations', f)),
    onSuccess: () => { toast.ok('Location saved'); qc.invalidateQueries({ queryKey: ['locations'] }); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!l) return null;
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} size="sm" title={l.id ? `Edit ${l.code}` : 'Add location'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" hint="e.g. Plant code 3021"><Input value={f.locationCode} onChange={set('locationCode')} className="font-mono" /></Field>
        <Field label="Type"><Select value={f.locationType} onChange={set('locationType')}><option value="PLANT">Plant</option><option value="BRANCH">Branch</option><option value="DEPOT">Depot</option></Select></Field>
        <Field label="Name" className="col-span-2"><Input value={f.locationName} onChange={set('locationName')} /></Field>
        <Field label="Address" className="col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <Field label="Status" className="col-span-2"><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="ONBOARDING">Onboarding (not yet live)</option><option value="INACTIVE">Inactive</option></Select></Field>
      </div>
    </Modal>
  );
}

function StoreModal({ s, onClose, locations }: { s: any; onClose: () => void; locations: any[] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState<any>({});
  useEffect(() => { if (s) setF({ locationId: s.locationId ?? '', sloc: s.sloc ?? '', name: s.name ?? '', status: s.status ?? 'ACTIVE' }); }, [s]);
  const m = useMutation({
    mutationFn: () => { const body = { ...f, locationId: Number(f.locationId) }; return s.id ? api.put(`/stores/${s.id}`, body) : api.post('/stores', body); },
    onSuccess: () => { toast.ok('Store saved'); qc.invalidateQueries({ queryKey: ['stores'] }); qc.invalidateQueries({ queryKey: ['locations'] }); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!s) return null;
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} size="sm" title={s.id ? `Edit store ${s.sloc}` : 'Add store'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <Field label="Location"><Select value={f.locationId} onChange={set('locationId')}><option value="">Select…</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="SLoc code" hint="Matches the SLoc column in material sheets"><Input value={f.sloc} onChange={set('sloc')} className="font-mono uppercase" /></Field>
          <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></Select></Field>
        </div>
        <Field label="Store name"><Input value={f.name} onChange={set('name')} /></Field>
        <Notice>Excel imports match rows to a store by Plant code + SLoc.</Notice>
      </div>
    </Modal>
  );
}
