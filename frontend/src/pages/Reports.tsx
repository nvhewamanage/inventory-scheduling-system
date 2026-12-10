import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, FileDown, FileSpreadsheet, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Empty, Field, Input, Loading, Modal, PageHeader, SearchInput, Select, StatusPill, statusLabel, useToast } from '../components/ui';
import { api, download, qs } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtNum } from '../lib/format';
import './Reports.css';

/** Reports: a plain index of reports. View opens one in a large window to filter it; Excel / PDF download it whole. */
export default function Reports() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState('');
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api.get<any[]>('/reports') });
  const key = params.get('report');
  const def = list.data?.find((r) => r.key === key);
  const open = (k: string | null) => setParams(k ? { report: k } : {});
  const quick = (k: string, format: 'xlsx' | 'pdf') => {
    setBusy(`${k}:${format}`);
    download(`/reports/${k}${qs({ format })}`).catch((e) => toast.err(e)).finally(() => setBusy(''));
  };

  if (list.isLoading) return <><PageHeader title="Reports" /><Loading /></>;

  const groups = [...new Set(list.data?.map((r) => r.group) ?? [])];
  return (
    <>
      <PageHeader title="Reports" description="View a report to filter it by period, branch or stock count, or download it in full." />
      <div className="rep-index">
        {groups.map((g) => (
          <section key={g} className="rep-section">
            <h2 className="rep-section-title">{g}</h2>
            <ul>
              {list.data!.filter((r) => r.group === g).map((r) => (
                <li key={r.key} className="rep-row">
                  <button className="rep-row-main" onClick={() => open(r.key)}>
                    <span className="rep-row-title">{r.title}</span>
                    <span className="rep-row-text">{r.description}</span>
                  </button>
                  <div className="rep-row-actions">
                    <button className="rep-link" disabled={!!busy} onClick={() => quick(r.key, 'xlsx')}>{busy === `${r.key}:xlsx` ? 'Preparing…' : 'Excel'}</button>
                    <button className="rep-link" disabled={!!busy} onClick={() => quick(r.key, 'pdf')}>{busy === `${r.key}:pdf` ? 'Preparing…' : 'PDF'}</button>
                    <Button size="sm" variant="secondary" onClick={() => open(r.key)}>View</Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {def && <ReportView def={def} onClose={() => open(null)} />}
    </>
  );
}

// ------------------------------------------------------------------ one report
type Period = 'all' | 'month' | '30' | '90' | 'custom';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'all', label: 'All time' }, { key: 'month', label: 'This month' }, { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 3 months' }, { key: 'custom', label: 'Choose dates…' },
];
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function periodRange(p: Period): { from: string; to: string } {
  const now = new Date();
  if (p === 'month') return { from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(now) };
  if (p === '30' || p === '90') return { from: day(new Date(now.getTime() - Number(p) * 86400_000)), to: day(now) };
  return { from: '', to: '' };
}
const EMPTY = { locationId: '', sessionId: '', status: '' };
const SHOWN = 1000;
const blank = (v: any) => v === null || v === undefined || v === '';
const isNum = (c: any) => c.type === 'number' || c.type === 'money';
const MONO = ['code', 'matCode', 'session', 'sloc', 'rackBin'];
const SETTLED_AS: Record<string, string> = {
  ACCEPT_BOOK: 'Book balance kept', ADJUSTED: 'Book balance changed', MATCHED_ON_RECOUNT: 'Recount matched the book',
};
/** Plain words for stored codes: resolutions by name, other codes like RECOUNT_REQUEST as "Recount request". */
function plain(v: any, c: any): string {
  const s = String(v);
  if (c.type === 'status') return statusLabel(s);
  if (c.key === 'resolution') return SETTLED_AS[s] ?? s;
  if (!MONO.includes(c.key) && /^[A-Z]{3,}(_[A-Z]+)*$/.test(s)) return s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
  return s;
}

function ReportView({ def, onClose }: { def: any; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const [period, setPeriod] = useState<Period>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [picked, setPicked] = useState<any>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { setF(EMPTY); setPeriod('all'); setCustom({ from: '', to: '' }); setSearch(''); setSort(null); setPicked(null); }, [def.key]);

  const has = (x: string) => def.filters.includes(x);
  const range = period === 'custom' ? custom : periodRange(period);
  const filters = { ...f, ...(has('dateRange') ? range : {}) };
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations'), enabled: has('location') });
  const sessions = useQuery({ queryKey: ['sessions', 'all-for-reports'], queryFn: () => api.get<any[]>('/sessions'), enabled: has('session') });
  const data = useQuery({ queryKey: ['report', def.key, filters], queryFn: () => api.get<any>(`/reports/${def.key}${qs(filters)}`) });
  useEffect(() => setPicked(null), [data.data]);
  const all: any[] = data.data?.rows ?? [];
  const showBranch = has('location') && (locations.data?.length ?? 0) > 1;
  const sessionList = (sessions.data ?? []).filter((s) => !f.locationId || String(s.locationId) === f.locationId);
  const filtered = Object.values(f).some(Boolean) || period !== 'all';
  const columns: any[] = def.columns;

  // Search, then sort, on screen only. The downloads use the filters above.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = !q ? all : all.filter((r) => columns.some((c) => {
      const v = r[c.key];
      return !blank(v) && (String(v).toLowerCase().includes(q) || plain(v, c).toLowerCase().includes(q));
    }));
    if (sort) {
      const c = columns.find((x) => x.key === sort.key);
      out = [...out].sort((a, b) => {
        const x = a[sort.key], y = b[sort.key];
        if (blank(x) || blank(y)) return blank(x) && blank(y) ? 0 : blank(x) ? 1 : -1; // empty cells last
        return (isNum(c) ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
      });
    }
    return out;
  }, [all, search, sort, columns]);

  // Columns with nothing in them are left out on screen (they stay in the downloads).
  const visible = all.length ? columns.filter((c) => all.some((r) => !blank(r[c.key]))) : columns;
  const hidden = columns.length - visible.length;
  const detail = picked && rows.includes(picked) ? picked : null; // a row the search has hidden closes its details
  const totals = columns.filter((c) => c.type === 'money').map((c) => ({ label: c.label, sum: rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) }));

  const exp = (format: 'xlsx' | 'pdf') => {
    setBusy(format);
    download(`/reports/${def.key}${qs({ ...filters, format })}`).catch((e) => toast.err(e)).finally(() => setBusy(''));
  };
  const set = (k: keyof typeof EMPTY) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'locationId' ? { sessionId: '' } : {}) }));
  const clear = () => { setF(EMPTY); setPeriod('all'); setCustom({ from: '', to: '' }); setSearch(''); };
  const sortBy = (key: string) => setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));

  const cell = (v: any, c: any) => {
    if (blank(v)) return <span className="rep-blank">—</span>;
    if (c.type === 'status') return <StatusPill status={v} />;
    if (c.type === 'date') return fmtDateTime(v);
    if (c.type === 'money') return <span className={Number(v) < 0 ? 'rep-negative' : ''}>{fmtMoney(v).replace('LKR ', '')}</span>;
    if (c.type === 'number') return <span className={c.key === 'difference' && Number(v) < 0 ? 'rep-negative' : ''}>{fmtNum(v)}</span>;
    return plain(v, c);
  };

  return (
    <Modal open onClose={onClose} size="full" title={def.title} description={def.description}
      footer={<>
        <span className="modal-footer-count">Downloads include the filters you chose{search ? ', but not the search' : ''}.</span>
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button variant="secondary" icon={<FileDown className="size-4" />} loading={busy === 'pdf'} disabled={!all.length} onClick={() => exp('pdf')}>Download PDF</Button>
        <Button icon={<FileSpreadsheet className="size-4" />} loading={busy === 'xlsx'} disabled={!all.length} onClick={() => exp('xlsx')}>Download Excel</Button>
      </>}>

      <div className="rep-toolbar">
        <Field label="Search" className="rep-tool-search">
          <SearchInput value={search} onChange={setSearch} placeholder="Mat Code, name, Counter…" />
        </Field>
        {has('dateRange') && (
          <Field label="Period" className="rep-tool">
            <Select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </Select>
          </Field>
        )}
        {has('dateRange') && period === 'custom' && (
          <>
            <Field label="From" className="rep-tool-date"><Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></Field>
            <Field label="To" className="rep-tool-date"><Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></Field>
          </>
        )}
        {showBranch && (
          <Field label="Branch" className="rep-tool">
            <Select value={f.locationId} onChange={set('locationId')}>
              <option value="">All branches</option>
              {locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
            </Select>
          </Field>
        )}
        {has('session') && (
          <Field label="Stock count" className="rep-tool">
            <Select value={f.sessionId} onChange={set('sessionId')}>
              <option value="">All stock counts</option>
              {sessionList.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </Select>
          </Field>
        )}
        {has('status') && (
          <Field label="Status" className="rep-tool">
            <Select value={f.status} onChange={set('status')}>
              <option value="">Any status</option>
              {def.statuses.map((s: string) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </Select>
          </Field>
        )}
        {(filtered || search) && <button className="rep-clear" onClick={clear}>Clear all</button>}
      </div>

      {!data.isLoading && !!all.length && (
        <div className="rep-summary">
          <span><b>{rows.length.toLocaleString()}</b> {rows.length === 1 ? 'row' : 'rows'}{search && ` of ${all.length.toLocaleString()}`}</span>
          {totals.map((t) => <span key={t.label}>{t.label} total: <b className={t.sum < 0 ? 'rep-negative' : ''}>{fmtMoney(t.sum).replace('LKR ', '')}</b></span>)}
          <span className="rep-summary-hint">Click a column heading to sort · click a row to see all its details{hidden ? ` · ${hidden} empty column${hidden === 1 ? '' : 's'} hidden` : ''}</span>
        </div>
      )}

      <div className="rep-body">
        <div className="rep-results">
          {data.isLoading ? <Loading /> : !rows.length ? (
            <Empty icon={<FileSpreadsheet className="size-5" />} title="Nothing to show">
              {search ? 'No rows match your search.' : filtered ? 'Try a longer period or clear the filters.' : 'There is no data for this report yet.'}
            </Empty>
          ) : (
            <div className="rep-table-wrap scroll-thin">
              <table className="tbl rep-table">
                <thead>
                  <tr>
                    {visible.map((c) => {
                      const dir = sort && sort.key === c.key ? sort.dir : 0;
                      return (
                        <th key={c.key} className={clsx(isNum(c) && 'num')} aria-sort={dir ? (dir === 1 ? 'ascending' : 'descending') : undefined}>
                          <button className={clsx('rep-sort', dir && 'is-active')} onClick={() => sortBy(c.key)}>
                            {c.label}
                            {dir === 1 && <ArrowUp className="size-3" />}
                            {dir === -1 && <ArrowDown className="size-3" />}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, SHOWN).map((row, i) => (
                    <tr key={i} className={clsx('rep-tr', detail === row && 'selected')} onClick={() => setPicked(detail === row ? null : row)}>
                      {visible.map((c) => (
                        <td key={c.key} className={clsx(isNum(c) && 'num', ['description', 'summary', 'name'].includes(c.key) && 'rep-wide', MONO.includes(c.key) && 'mono')}>{cell(row[c.key], c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > SHOWN && <p className="rep-more">The first {SHOWN.toLocaleString()} rows are shown here. The download has all {rows.length.toLocaleString()}.</p>}
            </div>
          )}
        </div>

        {detail && (
          <aside className="rep-detail" aria-label="Row details">
            <div className="rep-detail-head">
              <span>Details</span>
              <button className="icon-btn" onClick={() => setPicked(null)} aria-label="Close details"><X className="size-4" /></button>
            </div>
            <dl className="rep-detail-list scroll-thin">
              {columns.map((c) => (
                <div key={c.key} className="rep-detail-item">
                  <dt>{c.label}</dt>
                  <dd className={clsx(MONO.includes(c.key) && 'mono')}>{cell(detail[c.key], c)}</dd>
                </div>
              ))}
            </dl>
          </aside>
        )}
      </div>
    </Modal>
  );
}
