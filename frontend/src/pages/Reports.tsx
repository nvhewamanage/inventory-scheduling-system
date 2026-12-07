import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, Empty, Field, Input, Loading, PageHeader, Select, StatusPill, useToast } from '../components/ui';
import { api, download, qs } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtNum } from '../lib/format';

export default function Reports() {
  const toast = useToast();
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api.get<any[]>('/reports') });
  const [key, setKey] = useState<string>('');
  const [f, setF] = useState<any>({ locationId: '', sessionId: '', from: '', to: '', status: '' });
  useEffect(() => { if (!key && list.data?.length) setKey(list.data[0].key); }, [list.data, key]);
  useEffect(() => setF({ locationId: '', sessionId: '', from: '', to: '', status: '' }), [key]);
  const def = list.data?.find((r) => r.key === key);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  const sessions = useQuery({ queryKey: ['sessions', 'all-for-reports'], queryFn: () => api.get<any[]>('/sessions') });
  const data = useQuery({ queryKey: ['report', key, f], queryFn: () => api.get<any>(`/reports/${key}${qs(f)}`), enabled: !!key });
  const groups = [...new Set(list.data?.map((r) => r.group) ?? [])];
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  const exp = (format: string) => download(`/reports/${key}${qs({ ...f, format })}`).catch((e) => toast.err(e));

  const cell = (v: any, c: any) => {
    if (v === null || v === undefined || v === '') return <span className="text-zinc-300">—</span>;
    if (c.type === 'status') return <StatusPill status={v} />;
    if (c.type === 'date') return fmtDateTime(v);
    if (c.type === 'money') return <span className={Number(v) < 0 ? 'text-red-700' : ''}>{fmtMoney(v).replace('LKR ', '')}</span>;
    if (c.type === 'number') return fmtNum(v);
    return String(v);
  };

  return (
    <>
      <PageHeader eyebrow="Insights" title="Reports" description="Operational reports for Finance and management. Every export is recorded in the audit trail." />
      <div className="grid gap-5 xl:grid-cols-[260px_1fr]">
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g}>
              <div className="mb-1.5 px-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{g}</div>
              {list.data!.filter((r) => r.group === g).map((r) => (
                <button key={r.key} onClick={() => setKey(r.key)} className={clsx('mb-1 w-full rounded-lg px-3 py-2 text-left text-[13.5px]', key === r.key ? 'bg-white font-medium text-brand-700 shadow-sm ring-1 ring-line' : 'text-zinc-600 hover:bg-white/70')}>{r.title}</button>
              ))}
            </div>
          ))}
        </div>
        <div className="min-w-0">
          {def && (
            <Card title={def.title} subtitle={def.description} padded={false}
              actions={<><Button variant="secondary" size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={() => exp('xlsx')}>Excel</Button><Button variant="secondary" size="sm" icon={<FileDown className="size-4" />} onClick={() => exp('pdf')}>PDF</Button></>}>
              <div className="flex flex-wrap items-end gap-3 border-b border-line bg-zinc-50/50 px-5 py-3">
                {def.filters.includes('location') && <Field label="Location"><Select value={f.locationId} onChange={set('locationId')}><option value="">All</option>{locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}</Select></Field>}
                {def.filters.includes('session') && <Field label="Session"><Select value={f.sessionId} onChange={set('sessionId')}><option value="">All</option>{sessions.data?.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}</Select></Field>}
                {def.filters.includes('status') && <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="">All</option>{def.statuses.map((s: string) => <option key={s} value={s}>{s.replace('_', ' ').toLowerCase()}</option>)}</Select></Field>}
                {def.filters.includes('dateRange') && <><Field label="From"><Input type="date" value={f.from} onChange={set('from')} /></Field><Field label="To"><Input type="date" value={f.to} onChange={set('to')} /></Field></>}
                <div className="ml-auto pb-2 text-[13px] text-zinc-500">{data.data ? `${data.data.rows.length.toLocaleString()} rows` : ''}</div>
              </div>
              {data.isLoading ? <Loading /> : !data.data?.rows.length ? <Empty title="No rows for these filters" /> : (
                <div className="max-h-[62vh] overflow-auto scroll-thin">
                  <table className="tbl">
                    <thead><tr>{def.columns.map((c: any) => <th key={c.key} className={c.type === 'number' || c.type === 'money' ? 'num' : ''}>{c.label}</th>)}</tr></thead>
                    <tbody>
                      {data.data.rows.slice(0, 1000).map((row: any, i: number) => (
                        <tr key={i}>{def.columns.map((c: any) => <td key={c.key} className={clsx(c.type === 'number' || c.type === 'money' ? 'num' : '', c.key === 'description' || c.key === 'summary' ? 'max-w-[280px] truncate' : '', ['code', 'matCode', 'session'].includes(c.key) && 'mono')}>{cell(row[c.key], c)}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                  {data.data.rows.length > 1000 && <div className="px-4 py-3 text-xs text-zinc-500">Showing the first 1,000 rows — export for the full set.</div>}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
