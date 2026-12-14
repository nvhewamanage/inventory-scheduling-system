import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, CircleDashed, FileDown, FileText, Hourglass, Layers, ListChecks, Lock, Package, Pencil, Plus, RefreshCw, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Pager, SearchInput, Select, StatusPill, useToast } from '../components/ui';
import { MaterialImport } from '../components/MaterialImport';
import { ItemHistoryModal, useRangeSelection } from '../components/workflow';
import { api, download, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtMoney, fmtNum, matNo } from '../lib/format';
import BranchMaterials from './BranchMaterials';
import './Inventory.css';

type UpdateState = '' | 'UPDATED' | 'CHECKED' | 'IN_PROGRESS' | 'NOT_COUNTED';

/** The overview tiles: what happened to each material at its latest stock count. */
const STATE_TILES: { key: UpdateState; label: string; hint: string; icon: ReactNode; tone: string }[] = [
  { key: '', label: 'All materials', hint: 'Everything in this view', icon: <Layers className="update-tile-icon" />, tone: '' },
  { key: 'UPDATED', label: 'Book balance updated', hint: 'Changed after an approved count', icon: <RefreshCw className="update-tile-icon" />, tone: 'tone-updated' },
  { key: 'CHECKED', label: 'Checked, no change', hint: 'Count matched the book balance', icon: <CheckCircle2 className="update-tile-icon" />, tone: 'tone-checked' },
  { key: 'IN_PROGRESS', label: 'Being checked', hint: 'Counted, waiting for a decision', icon: <Hourglass className="update-tile-icon" />, tone: 'tone-progress' },
  { key: 'NOT_COUNTED', label: 'Not counted yet', hint: 'No stock count result yet', icon: <CircleDashed className="update-tile-icon" />, tone: '' },
];

/** Plain words for a count that is still being worked on. */
const IN_PROGRESS_LABEL: Record<string, [string, 'warning' | 'critical' | 'serious' | 'violet']> = {
  COUNTED: ['Waiting for check', 'violet'],
  DISCREPANCY: ['Difference found', 'critical'],
  RECOUNT: ['Recount asked', 'warning'],
  PENDING_APPROVAL: ['Waiting for approval', 'serious'],
  ASSIGNED: ['Being recounted', 'warning'],
};

/** The Material list page. Most people get the branch, then store, then sheet view; search results get the full list. */
export default function Inventory() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const role = user!.role.code;
  // Office roles pick a branch, then a store, then see its sheet (that's also where lists are uploaded).
  // Coming from the top search bar or from "Select items" on Documents shows the full searchable list instead.
  const branchView = ['BRANCH_MANAGER', 'STOCK_MANAGER', 'HEAD', 'FINANCE_MANAGER', 'ACCOUNTANT'].includes(role) && !params.get('q') && !params.get('select');
  return branchView ? <BranchMaterials /> : <MaterialList />;
}

function MaterialList() {
  const { can } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const [place, setPlace] = useState(''); // "loc:<id>" or "store:<id>"
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const [updateState, setUpdateState] = useState<UpdateState>('');
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [selecting, setSelecting] = useState(params.get('select') === '1');
  const [doc, setDoc] = useState<number[] | null>(null);

  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const stores = useQuery({ queryKey: ['stores', ''], queryFn: () => api.get<any[]>('/stores') });
  const [kind, placeId] = place.split(':');
  const filters = { locationId: kind === 'loc' ? placeId : '', storeId: kind === 'store' ? placeId : '', q, updateState };
  useEffect(() => setPage(1), [place, q, updateState]);
  const { data, isLoading, error } = useQuery({ queryKey: ['inventory', filters, page], queryFn: () => api.get<any>(`/stock-records${qs({ ...filters, page, pageSize: 100 })}`), placeholderData: (p) => p });
  const rows: any[] = data?.rows ?? [];
  const states = data?.states ?? {};
  const allCount = Object.values(states).reduce((n: number, v: any) => n + Number(v), 0);

  // row selection (only while choosing rows for an item document); persists across pages
  const { sel, toggle, setMany, clear, setSel } = useRangeSelection(useMemo(() => rows.map((r) => r.id), [rows]));
  const matchingIds = () => api.get<number[]>(`/stock-records${qs({ ...filters, idsOnly: 1 })}`);
  const selectAllMatching = async () => {
    const ids = await matchingIds();
    setSel(new Set([...sel, ...ids]));
    toast.info(`${ids.length.toLocaleString()} matching materials selected`);
  };
  const stopSelecting = () => { clear(); setSelecting(false); };
  const exp = (format: string) => download(`/stock-records/export${qs({ ...filters, format })}`).catch((e) => toast.err(e));
  const canDoc = can('document.generate');
  const openRow = (r: any) => {
    if (selecting) return;
    if (r.lastSessionItemId && can('session.view')) setHistoryId(r.lastSessionItemId);
    else if (can('material.manage')) setEdit(r);
  };

  return (
    <>
      <PageHeader title="Material list"
        description="Every material in the same layout as the CPSTL Excel sheet, with the result of its latest stock count."
        actions={<>
          <Button variant="secondary" icon={<FileDown className="size-4" />} onClick={() => exp('xlsx')}>Download Excel</Button>
          {canDoc && !selecting && <Button variant="secondary" icon={<ListChecks className="size-4" />} onClick={() => setSelecting(true)}>Select rows</Button>}
          {can('material.import') && <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import Excel</Button>}
          {can('material.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>Add material</Button>}
        </>} />

      <div className="update-overview">
        {STATE_TILES.map((t) => (
          <button key={t.key || 'all'} type="button" onClick={() => setUpdateState(t.key)} className={clsx('update-tile', t.tone, updateState === t.key && 'is-active')}>
            <span className="update-tile-head">{t.icon}{t.label}</span>
            <span className="update-tile-value">{(t.key ? states[t.key] ?? 0 : allCount).toLocaleString()}</span>
            <span className="update-tile-hint">{t.hint}</span>
          </button>
        ))}
      </div>

      <div className="inventory-filters">
        <Select className="inventory-store" value={place} onChange={(e) => setPlace(e.target.value)}>
          <option value="">All plants and stores</option>
          {locations.data?.map((l) => (
            <optgroup key={l.id} label={`${l.code} · ${l.name}`}>
              <option value={`loc:${l.id}`}>All stores in {l.code}</option>
              {stores.data?.filter((s) => s.locationId === l.id).map((s) => <option key={s.id} value={`store:${s.id}`}>{s.sloc} · {s.name}</option>)}
            </optgroup>
          ))}
        </Select>
        <SearchInput className="inventory-search" value={q} onChange={setQ} placeholder="Search Mat Code, description or Rack & Bin" />
      </div>

      {selecting && (
        <div className="selection-bar animate-in">
          <b className="tabular-nums">{sel.size.toLocaleString()}</b> selected — tick rows (Shift-click for a range)
          <button className="selection-bar-link" onClick={selectAllMatching}>Select all {data?.total.toLocaleString()} matching</button>
          <div className="selection-bar-spacer" />
          <Button size="sm" variant="secondary" icon={<X className="size-3.5" />} onClick={stopSelecting}>Done</Button>
          <Button size="sm" variant="accent" icon={<FileText className="size-3.5" />} disabled={!sel.size} onClick={() => setDoc([...sel])}>Make document</Button>
        </div>
      )}

      <ErrorBox error={error} />
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<Package className="size-5" />} title="No materials match">Try another store or clear the search.</Empty> : (
          <div className="sheet-scroll scroll-thin">
            <table className="sheet">
              <thead><tr>
                {selecting && <th className="col-check"><input type="checkbox" className="sheet-check" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setMany(rows.map((r) => r.id), e.target.checked)} /></th>}
                <th>Ser#</th><th>Mat Code</th><th>Description</th><th>Unit</th><th>Plant</th><th>SLoc</th><th>Rack & Bin</th>
                <th className="num">Book Balance</th><th className="num">Unit Price</th>
                <th className="num">1st Count</th><th className="num">2nd Count</th><th className="num">Short</th>
                <th>Latest count result</th>{can('material.manage') && <th className="col-actions" />}
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => openRow(r)}
                    className={clsx(sel.has(r.id) && 'selected', r.status === 'INACTIVE' && 'is-inactive', !selecting && (r.lastSessionItemId || can('material.manage')) && 'is-clickable')}>
                    {selecting && <td><input type="checkbox" className="sheet-check" checked={sel.has(r.id)} onClick={(e) => { e.stopPropagation(); toggle(r.id, e.shiftKey); }} readOnly /></td>}
                    <td className="col-ser">{r.serNo}</td>
                    <td className="mono">{matNo(r.matCode)}</td>
                    <td className="col-desc" title={r.description}>{r.description}{r.status === 'INACTIVE' && <Badge className="inactive-tag">inactive</Badge>}</td>
                    <td>{r.unit}</td>
                    <td className="mono">{r.plant}</td>
                    <td className="mono">{r.sloc}</td>
                    <td className="mono">{r.rackBin}</td>
                    <td className="num">{fmtNum(r.bookBalance)}</td>
                    <td className="num">{fmtNum(r.unitPrice)}</td>
                    <CountCell value={r.count1} />
                    <CountCell value={r.count2} />
                    <td className={clsx('num col-count col-short', r.short === null ? 'col-empty' : Number(r.short) === 0 ? 'is-zero' : 'has-diff')}>{r.short === null ? '—' : fmtNum(r.short)}</td>
                    <td className="col-result" title={r.lastSessionCode ? `Latest count: ${r.lastSessionCode}` : undefined}><CountResult r={r} /></td>
                    {can('material.manage') && <td className="col-actions"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={(e) => { e.stopPropagation(); setEdit(r); }} title="Edit material" /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="sheet-footer">
          <span className="sheet-footer-value">Book value in view: <b>{fmtMoney(data?.bookValue ?? 0)}</b></span>
          <Pager page={page} pageSize={100} total={data?.total ?? 0} onPage={setPage} />
        </div>
      </Card>
      <MaterialImport open={importing} onClose={() => setImporting(false)} />
      <RecordModal rec={edit} onClose={() => setEdit(null)} />
      <ItemHistoryModal itemId={historyId} onClose={() => setHistoryId(null)} />
      <DocumentModal open={!!doc} onClose={() => setDoc(null)} ids={doc ?? []} filters={filters} onDone={stopSelecting} />
    </>
  );
}

function CountCell({ value }: { value: unknown }) {
  return <td className={clsx('num col-count', value === null && 'col-empty')}>{value === null ? '—' : fmtNum(value)}</td>;
}

/** What happened at the latest count, in plain words, with the date and any open count. */
function CountResult({ r }: { r: any }) {
  const lock = r.activeSessionCode && (
    <Link to={`/sessions/${r.activeSessionId}`} onClick={(e) => e.stopPropagation()} className="result-lock">
      <Lock className="result-lock-icon" /> In count {r.activeSessionCode}
    </Link>
  );
  if (r.updateState === 'NOT_COUNTED') return <div className="result">{lock || <span className="result-none">Not counted yet</span>}</div>;
  let pill: ReactNode, meta: string;
  if (r.updateState === 'UPDATED') {
    pill = <StatusPill tone="good" label="Book balance updated" />;
    meta = `${fmtNum(r.countedBook)} → ${fmtNum(r.finalQty)} · ${fmtDate(r.checkedAt)}`;
  } else if (r.updateState === 'CHECKED') {
    pill = <StatusPill tone="info" label="Checked, no change" />;
    meta = fmtDate(r.checkedAt);
  } else {
    const [label, tone] = IN_PROGRESS_LABEL[r.lastItemStatus] ?? ['Being checked', 'warning'];
    pill = <StatusPill tone={tone} label={label} />;
    meta = `Counted ${fmtDate(r.countedAt)}`;
  }
  return <div className="result">{pill}<span className="result-meta">{meta}</span>{r.updateState !== 'IN_PROGRESS' && lock}</div>;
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
    <Modal open onClose={onClose} title={isNew ? 'Add stock record' : `Edit ${matNo(rec.matCode)}`} description={isNew ? 'New records are appended to the end of the store order.' : `${rec.plant}/${rec.sloc}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      {rec.activeSessionCode && <div className="record-lock"><Notice tone="warning">In open count {rec.activeSessionCode}: Book Balance and Rack & Bin are locked until it closes.</Notice></div>}
      <div className="record-form">
        {isNew && <Field label="Store" className="is-wide"><Select value={f.storeId} onChange={set('storeId')}><option value="">Select…</option>{stores.data?.map((s) => <option key={s.id} value={s.id}>{s.plant}/{s.sloc} · {s.name}</option>)}</Select></Field>}
        {isNew && <Field label="Mat Code" hint="Kept exactly as typed (leading zeros, letters)"><Input value={f.matCode} onChange={set('matCode')} className="mono" /></Field>}
        <Field label="Unit"><Input value={f.unit} onChange={set('unit')} /></Field>
        <Field label="Description" className="is-wide"><Input value={f.description} onChange={set('description')} /></Field>
        <Field label="Rack & Bin"><Input value={f.rackBin} onChange={set('rackBin')} className="mono" /></Field>
        <Field label="Ser#"><Input type="number" value={f.serNo} onChange={set('serNo')} /></Field>
        <Field label="Book Balance"><Input type="number" step="any" value={f.bookBalance} onChange={set('bookBalance')} /></Field>
        <Field label="Unit Price (LKR)"><Input type="number" step="any" value={f.unitPrice} onChange={set('unitPrice')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></Select></Field>
      </div>
    </Modal>
  );
}

export function DocumentModal({ open, onClose, ids, filters, onDone }: { open: boolean; onClose: () => void; ids: number[]; filters: object; onDone: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState('Selected inventory items');
  const [format, setFormat] = useState<'PDF' | 'XLSX'>('XLSX');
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
      <div className="doc-form">
        <Field label="Document title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="doc-formats">
          {(['PDF', 'XLSX'] as const).map((x) => (
            <button key={x} onClick={() => setFormat(x)} className={clsx('doc-format', format === x && 'is-active')}>{x === 'PDF' ? 'PDF (print)' : 'Excel (.xlsx)'}</button>
          ))}
        </div>
        <Notice>Read-only: this does not create a count session or assignment, reserve items, or change any quantity.</Notice>
      </div>
    </Modal>
  );
}
