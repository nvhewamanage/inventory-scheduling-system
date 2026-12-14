import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Hourglass, RotateCcw, Scale, Stamp } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, Empty, Loading, PageHeader, SearchInput, Segmented, Select, StatusPill, Tabs } from '../components/ui';
import { ItemHistoryModal, ResolveModal } from '../components/workflow';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtMoney, fmtNum, matNo } from '../lib/format';
import './Discrepancies.css';

type Tab = 'issues' | 'adjustments';
type Status = 'OPEN' | 'RECOUNT' | 'PENDING_APPROVAL' | 'RESOLVED';

export default function Discrepancies() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'issues';
  return (
    <>
      <PageHeader title="Discrepancies" description="Materials whose physical count did not match the book balance, and what is being done about each one." />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ key: 'issues', label: 'Discrepancies' }, { key: 'adjustments', label: 'Stock adjustments' }]} />
      {tab === 'issues' ? <DiscrepancyList initial={params.get('status')} /> : <AdjustmentHistory />}
    </>
  );
}

// ------------------------------------------------------------------ discrepancies
/** The four stages a discrepancy goes through, in plain words. Each tile is also the filter. */
const STAGES: { key: Status; label: string; hint: string; icon: ReactNode; tone: string }[] = [
  { key: 'OPEN', label: 'Needs a decision', hint: 'Keep the book balance or propose a new one', icon: <AlertTriangle className="disc-tile-icon" />, tone: 'is-critical' },
  { key: 'RECOUNT', label: 'Being recounted', hint: 'A Counter is counting it again', icon: <RotateCcw className="disc-tile-icon" />, tone: 'is-warning' },
  { key: 'PENDING_APPROVAL', label: 'Waiting for approval', hint: 'The Branch Manager must approve the new balance', icon: <Hourglass className="disc-tile-icon" />, tone: 'is-serious' },
  { key: 'RESOLVED', label: 'Settled', hint: 'Closed — nothing more to do', icon: <CheckCircle2 className="disc-tile-icon" />, tone: 'is-good' },
];

const SETTLED_AS: Record<string, string> = {
  ACCEPT_BOOK: 'Book balance kept',
  ADJUSTED: 'Book balance changed',
  MATCHED_ON_RECOUNT: 'Recount matched the book',
};

function DiscrepancyList({ initial }: { initial: string | null }) {
  const { can } = useAuth();
  const [stage, setStage] = useState<Status>(STAGES.some((s) => s.key === initial) ? (initial as Status) : 'OPEN');
  const [locationId, setLocationId] = useState('');
  const [q, setQ] = useState('');
  const [resolve, setResolve] = useState<any>(null);
  const [history, setHistory] = useState<number | null>(null);
  const locations = useQuery({ queryKey: ['locations'], queryFn: () => api.get<any[]>('/locations') });
  // every stage at once, so the tiles can show their counts
  const { data, isLoading } = useQuery({ queryKey: ['discrepancies', 'all', locationId, q], queryFn: () => api.get<any[]>(`/discrepancies${qs({ locationId, q })}`) });
  const all = data ?? [];
  const rows = all.filter((r) => r.status === stage);
  const count = (s: Status) => all.filter((r) => r.status === s).length;
  const short = rows.filter((r) => r.valueDifference < 0).reduce((n, r) => n + Number(r.valueDifference), 0);
  const over = rows.filter((r) => r.valueDifference > 0).reduce((n, r) => n + Number(r.valueDifference), 0);
  const canResolve = can('discrepancy.resolve');
  const current = STAGES.find((s) => s.key === stage)!;

  return (
    <>
      <div className="disc-tiles">
        {STAGES.map((s) => (
          <button key={s.key} type="button" onClick={() => setStage(s.key)} className={clsx('disc-tile', s.tone, stage === s.key && 'is-active')}>
            <span className="disc-tile-head">{s.icon}{s.label}</span>
            <span className="disc-tile-value">{isLoading ? '–' : count(s.key).toLocaleString()}</span>
            <span className="disc-tile-hint">{s.hint}</span>
          </button>
        ))}
      </div>

      <div className="disc-filters">
        {(locations.data?.length ?? 0) > 1 && (
          <Select className="disc-branch" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All branches</option>
            {locations.data?.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
          </Select>
        )}
        <SearchInput className="disc-search" value={q} onChange={setQ} placeholder="Search Mat Code or description" />
        {rows.length > 0 && (
          <span className="disc-totals">
            {short < 0 && <span className="is-short">Short {fmtMoney(-short, true)}</span>}
            {over > 0 && <span className="is-over">Over {fmtMoney(over, true)}</span>}
          </span>
        )}
      </div>

      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? (
          <Empty icon={<Scale className="size-5" />} title={stage === 'OPEN' ? 'Nothing needs a decision' : `Nothing ${current.label.toLowerCase()}`}>
            {stage === 'OPEN' ? 'Every counted material matches its book balance or has already been dealt with.' : undefined}
          </Empty>
        ) : (
          <div className="disc-table-wrap scroll-thin">
            <table className="tbl disc-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Store · Rack & Bin</th>
                  <th className="num">Book</th>
                  <th className="num">Counted</th>
                  <th className="num">Difference</th>
                  <th className="num">Value</th>
                  <th>{stage === 'RESOLVED' ? 'How it was settled' : 'Next step'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isShort = Number(r.difference) < 0;
                  const sessionOpen = ['ACTIVE', 'REVIEW', 'DRAFT'].includes(r.sessionStatus);
                  return (
                    <tr key={r.id}>
                      <td className="disc-material">
                        <button onClick={() => setHistory(r.sessionItemId)} className="disc-name" title="See every count of this material">{r.description}</button>
                        <div className="disc-sub"><span className="mono">{matNo(r.matCode)}</span> · <Link to={`/sessions/${r.sessionId}?tab=review`} className="mono disc-link">{r.sessionCode}</Link></div>
                      </td>
                      <td className="mono disc-where">{r.locationCode}/{r.sloc}{r.rackBin ? ` · ${r.rackBin}` : ''}</td>
                      <td className="num">{fmtNum(r.bookQty)}</td>
                      <td className="num">{fmtNum(r.countedQty)}</td>
                      <td className={clsx('num disc-diff', isShort ? 'is-short' : 'is-over')}>
                        {fmtNum(Math.abs(r.difference))} {r.unit} <span className="disc-diff-word">{isShort ? 'short' : 'over'}</span>
                      </td>
                      <td className={clsx('num disc-diff', isShort ? 'is-short' : 'is-over')}>{fmtMoney(Math.abs(r.valueDifference))}</td>
                      <td className="disc-next">
                        {r.status === 'OPEN' && (canResolve && sessionOpen
                          ? <Button size="sm" onClick={() => setResolve(r)}>Decide</Button>
                          : <span className="disc-next-text">Waiting for the accountant</span>)}
                        {r.status === 'RECOUNT' && <span className="disc-next-text">Recount in progress</span>}
                        {r.status === 'PENDING_APPROVAL' && <span className="disc-next-text">Branch Manager to approve</span>}
                        {r.status === 'RESOLVED' && (
                          <>
                            <span className="disc-next-text is-done">{SETTLED_AS[r.resolution] ?? 'Settled'}</span>
                            <span className="disc-next-meta">{r.resolvedBy ?? 'Automatically'}{r.resolvedAt ? ` · ${fmtDate(r.resolvedAt)}` : ''}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ResolveModal disc={resolve} onClose={() => setResolve(null)} />
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
    </>
  );
}

// ------------------------------------------------------------------ stock adjustments
function AdjustmentHistory() {
  const [decision, setDecision] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['approvals', 'history', decision], queryFn: () => api.get<any[]>(`/approvals${qs({ decision })}`) });
  const rows = data ?? [];
  return (
    <>
      <p className="disc-intro">A stock adjustment changes a material's book balance to the counted quantity. It takes effect only after the Branch Manager approves it.</p>
      <Segmented className="disc-segmented" value={decision} onChange={setDecision} options={[
        { key: '', label: 'All' }, { key: 'PENDING', label: 'Waiting' }, { key: 'APPROVED', label: 'Approved' }, { key: 'REJECTED', label: 'Rejected' },
      ]} />
      <Card padded={false}>
        {isLoading ? <Loading /> : !rows.length ? <Empty icon={<Stamp className="size-5" />} title="No stock adjustments" /> : (
          <div className="disc-table-wrap scroll-thin">
            <table className="tbl disc-table">
              <thead><tr><th>Material</th><th>Store</th><th className="num">Book balance</th><th className="num">Value change</th><th>Asked by</th><th>Decision</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="disc-material">
                      <div className="disc-name is-plain">{a.description}</div>
                      <div className="disc-sub"><span className="mono">{matNo(a.matCode)}</span> · {a.sessionCode}</div>
                    </td>
                    <td className="mono disc-where">{a.locationCode}/{a.sloc}</td>
                    <td className="num">{fmtNum(a.previousQty)} → <b>{fmtNum(a.proposedQty)}</b></td>
                    <td className={clsx('num disc-diff', a.changeValue < 0 ? 'is-short' : 'is-over')}>{fmtMoney(a.changeValue)}</td>
                    <td>{a.requestedBy}<div className="disc-next-meta">{fmtDate(a.requestedAt)}</div></td>
                    <td>
                      <StatusPill status={a.decision} />
                      {a.decidedBy && <div className="disc-next-meta">{a.decidedBy} · {fmtDate(a.decidedAt)}</div>}
                      {a.remarks && <div className="disc-remark" title={a.remarks}>“{a.remarks}”</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
