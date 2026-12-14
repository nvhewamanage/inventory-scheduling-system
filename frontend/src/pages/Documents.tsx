import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Package } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Empty, Loading, Notice, PageHeader, useToast } from '../components/ui';
import { api, download } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import './Documents.css';

export default function Documents() {
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['documents'], queryFn: () => api.get<any[]>('/documents') });
  const get = (d: any, format: 'xlsx' | 'pdf') =>
    download(`/documents/${d.id}/download?format=${format}`, d.fileName.replace(/\.\w+$/, `.${format}`)).catch((e) => toast.err(e));
  return (
    <>
      <PageHeader eyebrow="Inventory" title="Selected-item documents"
        description="Generate a PDF or Excel document containing only the rows you choose from the full inventory list. This is independent of stock counts and never changes data."
        actions={<Link to="/inventory?select=1"><Button icon={<Package className="size-4" />}>Select items</Button></Link>} />
      <div className="mb-4"><Notice>Open the <Link to="/inventory?select=1" className="font-medium underline">Material list</Link>, choose a store or search, tick the rows you need (Shift-click for ranges), then press <b>Make document</b>.</Notice></div>
      <Card title="Document history" subtitle="Every request is recorded with requester, time, items and format" padded={false}>
        {isLoading ? <Loading /> : !data?.length ? <Empty icon={<FileText className="size-5" />} title="No documents generated yet" /> : (
          <table className="tbl">
            <thead><tr><th>Title</th><th>Format</th><th className="num">Items</th><th>Requested by</th><th>When</th><th /></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id}>
                  <td><div className="font-medium">{d.title}</div><div className="mono text-xs text-zinc-500">{d.fileName}</div></td>
                  <td><Badge tone={d.format === 'PDF' ? 'critical' : 'good'}>{d.format}</Badge></td>
                  <td className="num">{d.itemCount.toLocaleString()}</td>
                  <td>{d.requestedBy}</td>
                  <td className="text-[13px]">{fmtDateTime(d.requestedAt)}</td>
                  <td>
                    <div className="doc-downloads">
                      <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => get(d, 'xlsx')}>Excel</Button>
                      <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => get(d, 'pdf')}>PDF</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-zinc-500">Re-downloading regenerates the document from the same item selection using current book data.</p>
    </>
  );
}
