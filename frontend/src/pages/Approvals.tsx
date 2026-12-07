import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, Stamp, X } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Segmented, Empty, Field, Loading, Modal, Notice, PageHeader, StatusPill, Textarea, useToast } from '../components/ui';
import { ItemHistoryModal, useRefreshWorkflow } from '../components/workflow';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, fmtSigned, relTime } from '../lib/format';

export default function Approvals() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'PENDING' | ''>('PENDING');
  const [decide, setDecide] = useState<{ a: any; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [history, setHistory] = useState<number | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['approvals', tab], queryFn: () => api.get<any[]>(`/approvals${tab ? '?decision=PENDING' : ''}`) });

  return (
    <>
      <PageHeader eyebrow="Operations" title="Stock adjustment approvals"
        description="Finance proposes an official adjustment after counting and review. Approving updates the book balance; rejecting returns the discrepancy to Finance." />
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ key: 'PENDING' as const, label: 'Awaiting decision' }, { key: '' as const, label: 'History' }]} />
      {isLoading ? <Loading /> : !data?.length ? <Card><Empty icon={<Stamp className="size-5" />} title={tab ? 'Nothing awaiting your decision' : 'No approvals yet'} /></Card> : tab === 'PENDING' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.map((a) => {
            const own = a.requestedById === user!.id;
            return (
              <div key={a.id} className="card animate-in p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-zinc-500"><span className="mono">#{a.id}</span> · <Badge>{a.locationCode}</Badge> <span className="mono">{a.sloc} · {a.rackBin}</span></div>
                    <button onClick={() => setHistory(a.sessionItemId)} className="mt-1 text-left text-[15px] font-semibold hover:text-brand-700">{a.description}</button>
                    <div className="mono text-[12.5px] text-zinc-500">{a.matCode} · {a.sessionCode}</div>
                  </div>
                  <StatusPill status="PENDING" />
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-zinc-50 py-2.5"><div className="text-xs text-zinc-500">Book balance</div><div className="text-lg font-semibold tabular-nums">{fmtNum(a.previousQty)}</div></div>
                  <div className="rounded-lg bg-brand-50 py-2.5"><div className="text-xs text-brand-700">Adjust to</div><div className="text-lg font-semibold tabular-nums text-brand-800">{fmtNum(a.proposedQty)}</div></div>
                  <div className={clsx('rounded-lg py-2.5', a.changeValue < 0 ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}><div className="text-xs">Change</div><div className="text-lg font-semibold tabular-nums">{fmtSigned(a.changeQty)}</div></div>
                </div>
                <div className="mt-3 flex justify-between text-[13px]"><span className="text-zinc-500">Value impact</span><b className={a.changeValue < 0 ? 'text-red-700' : 'text-amber-700'}>{fmtMoney(a.changeValue)}</b></div>
                <div className="mt-3 rounded-lg border border-line p-3 text-[13px]"><div className="mb-0.5 text-xs font-semibold text-zinc-500 uppercase">Justification</div>{a.justification}</div>
                <div className="mt-2 text-xs text-zinc-500">Proposed by {a.requestedBy} · {relTime(a.requestedAt)} · counted {a.attempts} time(s)</div>
                {own ? <div className="mt-4"><Notice tone="warning">You proposed this adjustment, so another approver must decide.</Notice></div> : (
                  <div className="mt-4 flex gap-2">
                    <Button variant="secondary" className="flex-1" icon={<X className="size-4" />} onClick={() => setDecide({ a, decision: 'REJECTED' })}>Reject</Button>
                    <Button variant="success" className="flex-1" icon={<Check className="size-4" />} onClick={() => setDecide({ a, decision: 'APPROVED' })}>Approve</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <Card padded={false}>
          <table className="tbl">
            <thead><tr><th>#</th><th>Material</th><th>Location</th><th className="num">Book → adjusted</th><th className="num">Value</th><th>Proposed by</th><th>Decision</th><th>Decided</th></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="mono">{a.id}</td>
                  <td><div className="max-w-[240px] truncate">{a.description}</div><div className="mono text-zinc-500">{a.matCode}</div></td>
                  <td className="mono">{a.locationCode}</td>
                  <td className="num">{fmtNum(a.previousQty)} → {fmtNum(a.proposedQty)}</td>
                  <td className="num">{fmtMoney(a.changeValue)}</td>
                  <td className="text-[13px]">{a.requestedBy}</td>
                  <td><StatusPill status={a.decision} />{a.remarks && <div className="mt-0.5 max-w-[200px] truncate text-xs text-zinc-500">{a.remarks}</div>}</td>
                  <td className="text-[13px]">{a.decidedBy ?? '—'}<div className="text-xs text-zinc-400">{fmtDateTime(a.decidedAt)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <DecideModal d={decide} onClose={() => setDecide(null)} />
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
    </>
  );
}

function DecideModal({ d, onClose }: { d: { a: any; decision: 'APPROVED' | 'REJECTED' } | null; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const [remarks, setRemarks] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/approvals/${d!.a.id}/decide`, { decision: d!.decision, remarks: remarks || undefined }),
    onSuccess: () => { toast.ok(d!.decision === 'APPROVED' ? 'Adjustment approved — book balance updated' : 'Adjustment rejected'); refresh(); setRemarks(''); onClose(); },
    onError: (e) => toast.err(e),
  });
  if (!d) return null;
  const approve = d.decision === 'APPROVED';
  return (
    <Modal open onClose={onClose} size="sm" title={approve ? 'Approve stock adjustment' : 'Reject stock adjustment'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={approve ? 'success' : 'danger'} loading={m.isPending} disabled={!approve && remarks.trim().length < 3} onClick={() => m.mutate()}>{approve ? 'Approve' : 'Reject'}</Button></>}>
      <p className="text-sm text-zinc-600">{approve
        ? <>The official book balance of <b>{d.a.matCode}</b> at {d.a.rackBin} changes from <b>{fmtNum(d.a.previousQty)}</b> to <b>{fmtNum(d.a.proposedQty)}</b>.</>
        : 'The discrepancy goes back to Finance as open. Please explain why.'}</p>
      <Field label={approve ? 'Remarks (optional)' : 'Reason for rejecting'} className="mt-4"><Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
    </Modal>
  );
}
