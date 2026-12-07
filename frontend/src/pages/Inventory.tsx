import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { FileDown, FileText, Lock, Package, Pencil, Plus, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Pager, SearchInput, Select, useToast } from '../components/ui';
import { useRangeSelection } from '../components/workflow';
import { api, download, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtMoney, fmtNum } from '../lib/format';

export default function Inventory() {
  const { can } = useAuth();
  const toast = useToast();
  const [locationId, setLocationId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const [rack, setRack] = useState('');
  const [inSession, setInSession] = useState('');
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [docOpen, setDocOpen] = useState(false);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const stores = useQuery({ queryKey: ['stores', locationId], queryFn: () => api.get<any[]>(`/stores${qs({ locationId })}`) });
  const filters = { locationId, storeId, q, rack, inSession };
  useEffect(() => setPage(1), [locationId, storeId, q, rack, inSession]);
  const { data, isLoading, error } = useQuery({ queryKey: ['inventory', filters, page], queryFn: () => api.get<any>(`/stock-records${qs({ ...filters, page, pageSize: 100 })}`), placeholderData: (p) => p });
  const rows: any[] = data?.rows ?? [];
  // selection persists across pages (for document generation)
  const { sel, toggle, setMany, clear, setSel } = useRangeSelection(useMemo(() => rows.map((r) => r.id), [rows]));
  const selectAllMatching = async () => {
    const ids = await api.get<number[]>(`/stock-records${qs({ ...filters, idsOnly: 1 })}`);
    setSel(new Set([...sel, ...ids]));
    toast.info(`${ids.length.toLocaleString()} matching items selected`);
  };
  const exp = (format: string) => download(`/stock-records/export${qs({ ...filters, format })}`).catch((e) => toast.err(e));

  return (
    <>
      <PageHeader eyebrow="Inventory" title="Material list"
        description="All stock records in CPSTL material-sheet order. The same Mat Code can appear in several stores and bins."
        actions={<>
          <Button variant="secondary" icon={<FileDown className="size-4" />} onClick={() => exp('xlsx')}>Export Excel</Button>
          {can('material.import') && <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import Excel</Button>}
          {can('material.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>Add record</Button>}
        </>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-auto" value={locationId} onChange={(e) => { setLocationId(e.target.value); setStoreId(''); }}>
          <option value="">All plants & depots</option>
          {locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
        </Select>
        <Select className="w-auto" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          <option value="">All stores</option>
          {stores.data?.map((s) => <option key={s.id} value={s.id}>{s.plant}/{s.sloc} · {s.name}</option>)}
        </Select>
        <Input className="w-32" value={rack} onChange={(e) => setRack(e.target.value)} placeholder="Rack prefix" />
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="Mat code or description" />
        <Select className="w-auto" value={inSession} onChange={(e) => setInSession(e.target.value)}>
          <option value="">Any count status</option><option value="any">In an open count</option><option value="none">Not in a count</option>
        </Select>
      </div>
      {sel.size > 0 && can('document.generate') && (
        <div className="animate-in sticky top-16 z-10 mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-ink-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <b className="tabular-nums">{sel.size.toLocaleString()}</b> selected
          <button className="text-zinc-300 underline-offset-2 hover:underline" onClick={selectAllMatching}>Select all {data?.total.toLocaleString()} matching</button>
          <div className="flex-1" />
          <Button size="sm" variant="secondary" icon={<X className="size-3.5" />} onClick={clear}>Clear</Button>
          <Button size="sm" className="bg-flame-500 text-ink-950 hover:bg-flame-400" icon={<FileText className="size-3.5" />} onClick={() => setDocOpen(true)}>Generate document</Button>
        </div>
      )}
      <ErrorBox error={error} />
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<Package className="size-5" />} title="No stock records match" /> : (
          <div className="max-h-[66vh] overflow-auto scroll-thin">
            <table className="tbl">
              <thead><tr>
                {can('document.generate') && <th className="w-8"><input type="checkbox" className="size-4 accent-brand-600" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setMany(rows.map((r) => r.id), e.target.checked)} /></th>}
                <th>Ser#</th><th>Mat Code</th><th>Description</th><th>Unit</th><th>Plant</th><th>SLoc</th><th>Rack & Bin</th><th className="num">Book Balance</th><th className="num">Unit Price</th><th>Count</th>{can('material.manage') && <th />}
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={clsx(sel.has(r.id) && 'selected', r.status === 'INACTIVE' && 'text-zinc-400')}>
                    {can('document.generate') && <td><input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(r.id)} onClick={(e) => toggle(r.id, e.shiftKey)} readOnly /></td>}
                    <td className="text-zinc-500 tabular-nums">{r.serNo}</td>
                    <td className="mono">{r.matCode}</td>
                    <td className="max-w-[300px] truncate">{r.description}{r.status === 'INACTIVE' && <Badge className="ml-2">inactive</Badge>}</td>
                    <td>{r.unit}</td>
                    <td className="mono">{r.plant}</td>
                    <td className="mono">{r.sloc}</td>
                    <td className="mono font-medium">{r.rackBin}</td>
                    <td className="num">{fmtNum(r.bookBalance)}</td>
                    <td className="num">{fmtNum(r.unitPrice, 2)}</td>
                    <td>{r.activeSessionCode ? <Link to={`/sessions/${r.activeSessionId}`}><Badge tone="warning"><Lock className="mr-1 size-3" />{r.activeSessionCode}</Badge></Link> : <span className="text-xs text-zinc-400">—</span>}</td>
                    {can('material.manage') && <td><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(r)} title="Edit" /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between border-t border-line">
          <span className="px-4 text-[13px] text-zinc-500">Book value in view: <b className="text-zinc-800">{fmtMoney(data?.bookValue ?? 0)}</b></span>
          <Pager page={page} pageSize={100} total={data?.total ?? 0} onPage={setPage} />
        </div>
      </Card>
      <ImportModal open={importing} onClose={() => setImporting(false)} />
      <RecordModal rec={edit} onClose={() => setEdit(null)} />
      <DocumentModal open={docOpen} onClose={() => setDocOpen(false)} ids={[...sel]} filters={filters} onDone={clear} />
    </>
  );
}

function RecordModal({ rec, onClose }: { rec: any; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const isNew = rec && !rec.id;
  const stores = useQuery({ queryKey: ['stores', ''], queryFn: () => api.get<any[]>('/stores'), enabled: !!rec });
  const [f, setF] = useState<any>({});
  useEffect(() => { if (rec) setF({ storeId: rec.storeId ?? '', matCode: rec.matCode ?? '', description: rec.description ?? '', unit: rec.unit ?? 'EA', rackBin: rec.rackBin ?? '', serNo: rec.serNo ?? '', bookBalance: rec.bookBalance ?? 0, unitPrice: rec.unitPrice ?? 0, status: rec.status ?? 'ACTIVE' }); }, [rec]);
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, storeId: Number(f.storeId), serNo: f.serNo === '' ? null : Number(f.serNo), bookBalance: Number(f.bookBalance), unitPrice: Number(f.unitPrice) };
      return isNew ? api.post('/stock-records', body) : api.put(`/stock-records/${rec.id}`, body);
    },
    onSuccess: () => { toast.ok(isNew ? 'Stock record added' : 'Stock record updated'); qc.invalidateQueries({ queryKey: ['inventory'] }); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!rec) return null;
  return (
    <Modal open onClose={onClose} title={isNew ? 'Add stock record' : `Edit ${rec.matCode}`} description={isNew ? 'New records are appended to the end of the store order.' : `${rec.plant}/${rec.sloc}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      {rec.activeSessionCode && <div className="mb-3"><Notice tone="warning">In open count {rec.activeSessionCode}: Book Balance and Rack & Bin are locked until it closes.</Notice></div>}
      <div className="grid grid-cols-2 gap-3">
        {isNew && <Field label="Store" className="col-span-2"><Select value={f.storeId} onChange={set('storeId')}><option value="">Select…</option>{stores.data?.map((s) => <option key={s.id} value={s.id}>{s.plant}/{s.sloc} · {s.name}</option>)}</Select></Field>}
        {isNew && <Field label="Mat Code" hint="Kept exactly as typed (leading zeros, letters)"><Input value={f.matCode} onChange={set('matCode')} className="font-mono" /></Field>}
        <Field label="Unit"><Input value={f.unit} onChange={set('unit')} /></Field>
        <Field label="Description" className="col-span-2"><Input value={f.description} onChange={set('description')} /></Field>
        <Field label="Rack & Bin"><Input value={f.rackBin} onChange={set('rackBin')} className="font-mono" /></Field>
        <Field label="Ser#"><Input type="number" value={f.serNo} onChange={set('serNo')} /></Field>
        <Field label="Book Balance"><Input type="number" step="any" value={f.bookBalance} onChange={set('bookBalance')} /></Field>
        <Field label="Unit Price (LKR)"><Input type="number" step="any" value={f.unitPrice} onChange={set('unitPrice')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></Select></Field>
      </div>
    </Modal>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [updateBalances, setUpdateBalances] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFile(null); setPreview(null); setErr(null); } }, [open]);
  const run = async (mode: 'preview' | 'commit') => {
    if (!file) return;
    setBusy(true); setErr(null);
    const fd = new FormData();
    fd.append('file', file); fd.append('mode', mode); fd.append('updateBalances', String(updateBalances));
    try {
      const r = await api.upload('/stock-records/import', fd);
      setPreview(r);
      if (mode === 'commit') { toast.ok('Import complete', `${r.created} new, ${r.updated} updated`); qc.invalidateQueries({ queryKey: ['inventory'] }); }
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Import material list (Excel)" description="Reads the INVENTORY sheet in the CPSTL layout (Ser#, Mat Code, Description, Unit, Plant, SLoc, Rack & Bin, Book Balance, Unit Price…). Plant + SLoc must match an existing store."
      footer={<>
        <Button variant="secondary" onClick={onClose}>{preview?.committed ? 'Close' : 'Cancel'}</Button>
        {!preview?.committed && <Button variant="secondary" onClick={() => run('preview')} loading={busy && !preview} disabled={!file}>Preview</Button>}
        {preview && !preview.committed && <Button onClick={() => run('commit')} loading={busy} disabled={!preview.validRows}>Import {preview.created + preview.updated} changes</Button>}
      </>}>
      <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 px-6 py-8 text-center hover:border-brand-400 hover:bg-brand-50/30">
        <Upload className="mb-2 size-6 text-zinc-400" />
        <span className="text-sm font-medium">{file ? file.name : 'Choose .xls or .xlsx file'}</span>
        <span className="text-xs text-zinc-500">{file ? `${(file.size / 1024).toFixed(0)} KB` : 'e.g. 3045.XLS, HARD.XLS'}</span>
        <input type="file" accept=".xls,.xlsx" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
      </label>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={updateBalances} onChange={(e) => setUpdateBalances(e.target.checked)} /> Update Book Balance and Unit Price of existing records</label>
      <div className="mt-3"><ErrorBox error={err} /></div>
      {preview && (
        <div className="mt-4 space-y-3">
          {preview.committed && <Notice tone="good">Imported successfully.</Notice>}
          <div className="grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-6">
            {[['Rows', preview.totalRows], ['New materials', preview.newMaterials], ['New records', preview.created], ['Updated', preview.updated], ['Unchanged', preview.unchanged], ['Locked (in count)', preview.lockedSkipped]].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-zinc-50 py-2"><div className="text-lg font-semibold tabular-nums">{v}</div><div className="text-[11px] text-zinc-500">{l}</div></div>
            ))}
          </div>
          {preview.unknownStores.length > 0 && <Notice tone="warning">Unknown Plant/SLoc (rows skipped): {preview.unknownStores.map((u: any) => `${u.store} (${u.rows})`).join(', ')}. Add these stores under Plants & stores first.</Notice>}
          {preview.errorCount > 0 && <Notice tone="warning">{preview.errorCount} row error(s): {preview.errors.slice(0, 4).map((e: any) => `row ${e.rowNo}: ${e.message}`).join('; ')}</Notice>}
          {preview.lockedSkipped > 0 && <Notice>{preview.lockedSkipped} record(s) are in an open stocktake; their balances will not change.</Notice>}
          <div className="max-h-56 overflow-auto rounded-lg border border-line scroll-thin">
            <table className="tbl"><thead><tr><th>Row</th><th>Mat Code</th><th>Description</th><th>Plant/SLoc</th><th>Rack & Bin</th><th className="num">Book</th></tr></thead>
              <tbody>{preview.sample.map((r: any) => <tr key={r.rowNo}><td>{r.rowNo}</td><td className="mono">{r.matCode}</td><td className="max-w-[220px] truncate">{r.description}</td><td className="mono">{r.plant}/{r.sloc}</td><td className="mono">{r.rackBin}</td><td className="num">{fmtNum(r.bookBalance)}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function DocumentModal({ open, onClose, ids, filters, onDone }: { open: boolean; onClose: () => void; ids: number[]; filters: object; onDone: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState('Selected inventory items');
  const [format, setFormat] = useState<'PDF' | 'XLSX'>('PDF');
  const m = useMutation({
    mutationFn: async () => {
      const r = await api.post<{ id: number; fileName: string }>('/documents', { title, format, stockRecordIds: ids, filters });
      await download(`/documents/${r.id}/download`, r.fileName);
      return r;
    },
    onSuccess: () => { toast.ok('Document generated', 'Recorded in your document history.'); qc.invalidateQueries({ queryKey: ['documents'] }); onDone(); onClose(); },
    onError: (e) => toast.err(e),
  });
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Generate item document" description={`${ids.length.toLocaleString()} selected items · CPSTL material columns`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={title.trim().length < 2}>Generate & download</Button></>}>
      <div className="space-y-3">
        <Field label="Document title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          {(['PDF', 'XLSX'] as const).map((x) => (
            <button key={x} onClick={() => setFormat(x)} className={clsx('rounded-lg border px-3 py-2.5 text-sm font-medium', format === x ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-zinc-300 text-zinc-600')}>{x === 'PDF' ? 'PDF (print)' : 'Excel (.xlsx)'}</button>
          ))}
        </div>
        <Notice>Read-only: this does not create a count session or assignment, reserve items, or change any quantity.</Notice>
      </div>
    </Modal>
  );
}
