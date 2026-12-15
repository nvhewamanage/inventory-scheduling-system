import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Building2, ChevronRight, FileDown, FileSpreadsheet, Search, Upload, Warehouse } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MaterialImport } from '../components/MaterialImport';
import { Button, Empty, Loading, Modal, PageHeader, useToast } from '../components/ui';
import { api, download, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtMoney, fmtNum, matNo } from '../lib/format';
import './BranchMaterials.css';

/**
 * Material list: pick a branch, then a store, and its list opens in a window laid out like the
 * CPSTL INVENTORY sheet. Accountants only see the branches they work for.
 */
export default function BranchMaterials() {
  const [branch, setBranch] = useState<any>(null);
  const [store, setStore] = useState<any>(null);
  const [uploadTo, setUploadTo] = useState<any>(null);
  const { can, user } = useAuth();
  const canUpload = can('material.import');
  // Accountants see every branch's data elsewhere, but this page lists only the branches they work for
  // (none until the System Administrator links them).
  const isAccountant = user!.role.code === 'ACCOUNTANT';
  const allBranches = can('scope.all') && !isAccountant;
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const branches = (locations.data ?? []).filter((l) => !isAccountant || user!.branchIds.includes(l.id));
  const stores = useQuery({ queryKey: ['stores', String(branch?.id ?? '')], queryFn: () => api.get<any[]>(`/stores?locationId=${branch.id}`), enabled: !!branch });

  return (
    <>
      <PageHeader title="Material list"
        description={branch ? `Open a store's material list${canUpload ? ', or upload a new one from Excel' : ''}.` : allBranches ? 'Choose a branch to see its stores.' : 'Choose your branch to see its stores.'} />

      <nav className="bm-crumbs" aria-label="Breadcrumb">
        <button className={clsx('bm-crumb', !branch && 'is-current')} onClick={() => setBranch(null)}>{allBranches ? 'All branches' : 'My branches'}</button>
        {branch && <><ChevronRight className="bm-crumb-sep" /><span className="bm-crumb is-current">{branch.code} · {branch.name}</span></>}
      </nav>

      {!branch ? (
        locations.isLoading ? <Loading /> : !branches.length ? <Empty icon={<Building2 className="size-5" />} title={allBranches ? 'No branches yet' : isAccountant ? "You're not linked to a branch yet" : 'No branch assigned'}>
          {allBranches ? 'Add branches and stores under Branches & stores.' : isAccountant ? 'Ask the System Administrator to add your branches under Staff accounts.' : 'Ask the system administrator to give you access to your branch.'}</Empty> : (
          <div className="bm-grid">
            {branches.map((l) => (
              <button key={l.id} className="bm-card" onClick={() => setBranch(l)}>
                <span className="bm-card-icon"><Building2 className="size-5" /></span>
                <span className="bm-card-body">
                  <span className="bm-card-code">{l.code}</span>
                  <span className="bm-card-title">{l.name}</span>
                  <span className="bm-card-meta">{l.storeCount} store{Number(l.storeCount) === 1 ? '' : 's'} · {fmtNum(l.recordCount)} materials</span>
                </span>
                <ChevronRight className="bm-card-go" />
              </button>
            ))}
          </div>
        )
      ) : stores.isLoading ? <Loading /> : !stores.data?.length ? <Empty icon={<Warehouse className="size-5" />} title="No stores in this branch" /> : (
        <div className="bm-grid">
          {stores.data.map((s) => <StoreCard key={s.id} store={s} onOpen={() => setStore(s)} onUpload={canUpload ? () => setUploadTo(s) : undefined} />)}
        </div>
      )}

      <SheetWindow store={store} onClose={() => setStore(null)} onUpload={canUpload ? () => setUploadTo(store) : undefined} />
      <MaterialImport open={!!uploadTo} store={uploadTo ?? undefined} onClose={() => setUploadTo(null)} />
    </>
  );
}

/** One store, with how much of its list has a count result. */
function StoreCard({ store, onOpen, onUpload }: { store: any; onOpen: () => void; onUpload?: () => void }) {
  const { data } = useQuery({ queryKey: ['inventory', 'store-summary', store.id], queryFn: () => api.get<any>(`/stock-records${qs({ storeId: store.id, pageSize: 1 })}`) });
  const st = data?.states ?? {};
  const total = Number(store.recordCount) || 0;
  const done = Number(st.UPDATED ?? 0) + Number(st.CHECKED ?? 0);
  return (
    <div className="bm-store">
    <button className="bm-card is-store-card" onClick={onOpen} disabled={!total}>
      <span className="bm-card-icon is-store"><FileSpreadsheet className="size-5" /></span>
      <span className="bm-card-body">
        <span className="bm-card-code">{store.plant} / {store.sloc}</span>
        <span className="bm-card-title">{store.name}</span>
        <span className="bm-card-meta">{total ? `${fmtNum(total)} materials · ${fmtMoney(store.bookValue, true)}` : 'No material list yet'}</span>
        {data && total > 0 && (
          <span className="bm-card-status">
            <span className="bm-tag is-updated">{st.UPDATED ?? 0} updated</span>
            <span className="bm-tag is-checked">{st.CHECKED ?? 0} checked</span>
            {Number(st.IN_PROGRESS) > 0 && <span className="bm-tag is-progress">{st.IN_PROGRESS} being checked</span>}
            <span className="bm-tag">{st.NOT_COUNTED ?? 0} not counted</span>
          </span>
        )}
        {total > 0 && <span className="bm-progress" title={`${done} of ${total} counted and settled`}><span className="bm-progress-fill" style={{ width: `${(done / total) * 100}%` }} /></span>}
      </span>
      {total > 0 && <ChevronRight className="bm-card-go" />}
    </button>
    <div className="bm-store-actions">
      {total > 0 && <Button size="sm" variant="secondary" icon={<FileSpreadsheet className="size-3.5" />} onClick={onOpen}>Open list</Button>}
      {onUpload && <Button size="sm" variant={total ? 'ghost' : 'accent'} icon={<Upload className="size-3.5" />} onClick={onUpload}>{total ? 'Upload new list' : 'Upload material list'}</Button>}
    </div>
    </div>
  );
}

// --- Spreadsheet window ---
const COLUMNS: { key: string; label: string; num?: boolean; text?: boolean }[] = [
  { key: 'serNo', label: 'Ser#', num: true },
  { key: 'matCode', label: 'Mat Code', text: true },
  { key: 'description', label: 'Description', text: true },
  { key: 'unit', label: 'Unit', text: true },
  { key: 'plant', label: 'Plant', num: true },
  { key: 'sloc', label: 'SLoc', text: true },
  { key: 'rackBin', label: 'Rack & Bin', text: true },
  { key: 'bookBalance', label: 'Book Balance', num: true },
  { key: 'unitPrice', label: 'Unit Price', num: true },
  { key: 'count1', label: '1st Count', num: true },
  { key: 'count2', label: '2nd Count', num: true },
  { key: 'short', label: 'Short', num: true },
];
const LETTERS = COLUMNS.map((_, i) => String.fromCharCode(65 + i));
const PAGE = 1000;

/**
 * Shows values the way Excel's "General" format does: plain numbers with no thousands
 * separators, and empty cells left blank. Text is shown as stored, so Mat Codes keep their zeros.
 */
const cellText = (v: unknown, numeric?: boolean) => (v === null || v === undefined || v === '' ? '' : numeric ? String(Number(v)) : String(v));
const isNumeric = (c: { num?: boolean; text?: boolean }) => !!c.num && !c.text;
/** A cell as shown: rows uploaded without a material number show an empty Mat Code, as in the downloaded sheet. */
const shown = (row: any, c: { key: string; num?: boolean; text?: boolean }) =>
  cellText(c.key === 'matCode' && row && matNo(row.matCode) !== row.matCode ? '' : row?.[c.key], isNumeric(c));

function SheetWindow({ store, onClose, onUpload }: { store: any; onClose: () => void; onUpload?: () => void }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [find, setFind] = useState('');
  const [cell, setCell] = useState<{ r: number; c: number }>({ r: 1, c: 0 });
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { setPage(1); setFind(''); setCell({ r: 1, c: 0 }); }, [store?.id]);
  const { data, isLoading } = useQuery({
    queryKey: ['inventory', 'sheet', store?.id, page],
    queryFn: () => api.get<any>(`/stock-records${qs({ storeId: store.id, page, pageSize: PAGE })}`),
    enabled: !!store,
  });
  const rows: any[] = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const fileName = store ? `${store.plant}_${store.sloc}.xlsx` : '';

  // row 1 is the header row, like the sheet; data starts at row 2
  const value = (r: number, c: number) => (r === 1 ? COLUMNS[c].label : shown(rows[r - 2], COLUMNS[c]));
  const sheetRow = (i: number) => (page - 1) * PAGE + i + 2;

  // keep the selected cell in view
  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(`[data-cell="${cell.r}-${cell.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cell]);
  const onKey = (e: KeyboardEvent) => {
    const move: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [1, 0], Tab: [0, 1] };
    const d = move[e.key];
    if (!d) return;
    e.preventDefault();
    setCell(({ r, c }) => ({ r: Math.min(Math.max(1, r + d[0]), rows.length + 1), c: Math.min(Math.max(0, c + d[1]), COLUMNS.length - 1) }));
  };
  const jump = (e: React.FormEvent) => {
    e.preventDefault();
    const t = find.trim().toLowerCase();
    if (!t) return;
    const start = cell.r - 1; // search after the current row, then wrap
    const order = [...rows.keys()].map((i) => (i + start) % rows.length);
    const hit = order.find((i) => ['matCode', 'description', 'rackBin'].some((k) => String(rows[i][k] ?? '').toLowerCase().includes(t)));
    if (hit === undefined) return toast.info('Not found on this sheet', `"${find.trim()}"`);
    setCell({ r: hit + 2, c: String(rows[hit].matCode).toLowerCase().includes(t) ? 1 : String(rows[hit].rackBin).toLowerCase().includes(t) ? 6 : 2 });
    grid.current?.focus();
  };
  const exp = () => download(`/stock-records/export${qs({ storeId: store.id, format: 'xlsx' })}`, fileName).catch((e) => toast.err(e));

  return (
    <Modal open={!!store} onClose={onClose} size="full" title={store ? `${store.plant} / ${store.sloc} — ${store.name}` : ''}
      description="The store's material list as it appears in the INVENTORY sheet, with the latest stock count results.">
      {isLoading ? <Loading /> : (
        <div className="xl-window">
          <div className="xl-toolbar">
            <span className="xl-file"><FileSpreadsheet className="xl-file-icon" />{fileName}</span>
            <form onSubmit={jump} className="xl-find">
              <Search className="xl-find-icon" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find Mat Code, description or Rack & Bin — press Enter" />
            </form>
            {onUpload && <Button size="sm" variant="secondary" icon={<Upload className="size-3.5" />} onClick={onUpload}>Upload new list</Button>}
            <Button size="sm" variant="secondary" icon={<FileDown className="size-3.5" />} onClick={exp}>Download Excel</Button>
          </div>
          <div className="xl-formula">
            <span className="xl-namebox">{LETTERS[cell.c]}{cell.r === 1 ? 1 : sheetRow(cell.r - 2)}</span>
            <span className="xl-fx">fx</span>
            <span className="xl-formula-value">{value(cell.r, cell.c)}</span>
          </div>
          <div ref={grid} className="xl-grid scroll-thin" tabIndex={0} onKeyDown={onKey}>
            <table className="xl-table">
              <colgroup><col className="xl-col-rownum" />{COLUMNS.map((c) => <col key={c.key} className={`xl-col-${c.key}`} />)}</colgroup>
              <thead>
                <tr>
                  <th className="xl-corner" />
                  {LETTERS.map((l, c) => <th key={l} className={clsx('xl-letter', cell.c === c && 'is-active')}>{l}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="xl-header-row">
                  <th className={clsx('xl-rownum', cell.r === 1 && 'is-active')}>1</th>
                  {COLUMNS.map((col, c) => (
                    <td key={col.key} data-cell={`1-${c}`} onClick={() => setCell({ r: 1, c })} className={clsx(cell.r === 1 && cell.c === c && 'is-selected')}>{col.label}</td>
                  ))}
                </tr>
                {rows.map((row, i) => (
                  <tr key={row.id}>
                    <th className={clsx('xl-rownum', cell.r === i + 2 && 'is-active')}>{sheetRow(i)}</th>
                    {COLUMNS.map((col, c) => {
                      const v = shown(row, col);
                      return (
                        <td key={col.key} data-cell={`${i + 2}-${c}`} onClick={() => setCell({ r: i + 2, c })}
                          className={clsx(isNumeric(col) ? 'is-number' : 'is-text', col.key === 'short' && v !== '' && Number(v) !== 0 && 'is-short', cell.r === i + 2 && cell.c === c && 'is-selected')}>
                          {v}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <div className="xl-empty">This store has no materials yet.</div>}
          </div>
          <div className="xl-status">
            <span className="xl-tab">INVENTORY</span>
            <span className="xl-status-text">{total.toLocaleString()} materials</span>
            {pages > 1 && (
              <span className="xl-pages">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Previous</button>
                <span>Rows {((page - 1) * PAGE + 1).toLocaleString()}–{Math.min(total, page * PAGE).toLocaleString()}</span>
                <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next ›</button>
              </span>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
