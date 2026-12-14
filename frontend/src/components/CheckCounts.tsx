import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCheck, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { fmtMoney, fmtNum, fmtSigned, matNo } from '../lib/format';
import { Button, ConfirmDialog, Empty, Loading, SearchInput, Tabs, useToast } from './ui';
import { ItemHistoryModal, RecountModal, ResolveModal, useRangeSelection, useRefreshWorkflow } from './workflow';
import './CheckCounts.css';

type Stage = 'COUNTED' | 'DISCREPANCY' | 'RECOUNT,PENDING_APPROVAL' | 'VERIFIED,ADJUSTED';
const STAGES: { key: Stage; label: string; help: string }[] = [
  { key: 'COUNTED', label: 'To confirm', help: 'These counts match the book balance. Confirm them, or tick a few to count again as a spot check.' },
  { key: 'DISCREPANCY', label: 'Different from book', help: 'The count does not match the book balance. Click Decide on each one.' },
  { key: 'RECOUNT,PENDING_APPROVAL', label: 'Waiting', help: 'Being counted again, or waiting for the Branch Manager to approve a change. Nothing to do here for now.' },
  { key: 'VERIFIED,ADJUSTED', label: 'Done', help: 'Confirmed counts and approved book balance changes.' },
];
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th'];
const lastCount = (r: any) => r.count3 ?? r.count2 ?? r.count1;

/** Check the submitted counts of one stock count: confirm the ones that match, decide on the ones that don't. */
export function CheckCounts({ s, open }: { s: any; open: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshWorkflow();
  const st = s.stats;
  const counts: Record<Stage, number> = {
    COUNTED: st.counted, DISCREPANCY: st.discrepancy, 'RECOUNT,PENDING_APPROVAL': st.recount + st.pendingApproval, 'VERIFIED,ADJUSTED': st.verified + st.adjusted,
  };
  const [stage, setStage] = useState<Stage>(st.counted ? 'COUNTED' : st.discrepancy ? 'DISCREPANCY' : 'COUNTED');
  const [search, setSearch] = useState('');
  const [history, setHistory] = useState<number | null>(null);
  const [resolve, setResolve] = useState<any>(null);
  const [recount, setRecount] = useState<any[] | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const cfg = useQuery({ queryKey: ['config'], queryFn: () => api.get<any[]>('/config') });
  const maxAttempts = Number(cfg.data?.find((c) => c.key === 'max_count_attempts')?.value ?? 3);
  const { data, isLoading } = useQuery({ queryKey: ['session-items', s.id, 'review', stage], queryFn: () => api.get<any>(`/sessions/${s.id}/items?status=${stage}&pageSize=2000`) });

  const q = search.trim().toLowerCase();
  const all: any[] = data?.rows ?? [];
  const rows = useMemo(() => (!q ? all : all.filter((r) => [r.rackBin, r.matCode, r.description, r.lastCounter].some((v) => String(v ?? '').toLowerCase().includes(q)))), [all, q]);
  const { sel, toggle, setMany, clear } = useRangeSelection(useMemo(() => rows.map((r) => r.id), [rows]));
  useEffect(() => { clear(); setSearch(''); }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = rows.filter((r) => sel.has(r.id));

  const canConfirm = open && stage === 'COUNTED' && can('count.review');
  const canRecount = open && stage === 'COUNTED' && can('recount.manage');
  const ticking = canConfirm || canRecount;
  const verify = useMutation({
    mutationFn: (ids: number[]) => api.post('/review/verify', { sessionItemIds: ids }),
    onSuccess: (r: any) => { toast.ok(`${r.verified} count${r.verified === 1 ? '' : 's'} confirmed`); clear(); setConfirmAll(false); refresh(); },
    onError: (e) => toast.err(e),
  });
  const info = STAGES.find((x) => x.key === stage)!;

  const outcome = (r: any) => {
    if (r.status === 'RECOUNT') return <span className="chk-state is-wait">Being counted again</span>;
    if (r.status === 'PENDING_APPROVAL') return <span className="chk-state is-wait">Waiting for approval</span>;
    if (r.status === 'ADJUSTED') return <span className="chk-state is-done">Book balance changed</span>;
    if (r.status === 'VERIFIED') return <span className="chk-state is-done">Confirmed</span>;
    return null;
  };

  return (
    <div className="chk">
      <Tabs<Stage> value={stage} onChange={setStage} tabs={STAGES.map((x) => ({ key: x.key, label: x.label, count: counts[x.key] }))} />

      <div className="chk-bar">
        <p className="chk-help">{info.help}</p>
        <div className="chk-actions">
          {all.length > 6 && <SearchInput className="chk-search" value={search} onChange={setSearch} placeholder="Rack & Bin, Mat Code, name…" />}
          {selected.length > 0 ? (
            <>
              {canRecount && <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setRecount(selected)}>Count again ({selected.length})</Button>}
              {canConfirm && <Button variant="success" icon={<CheckCheck className="size-4" />} loading={verify.isPending} onClick={() => verify.mutate(selected.map((r) => r.id))}>Confirm {selected.length}</Button>}
            </>
          ) : canConfirm && rows.length > 0 && (
            <Button variant="success" icon={<CheckCheck className="size-4" />} onClick={() => setConfirmAll(true)}>{q ? `Confirm these ${rows.length}` : `Confirm all ${rows.length}`}</Button>
          )}
        </div>
      </div>

      <div className="chk-table-card">
        {isLoading ? <Loading /> : !rows.length ? (
          <Empty icon={<CheckCheck className="size-5" />} title={q ? 'No match' : 'Nothing here'}>
            {q ? 'No material matches your search.' : stage === 'COUNTED' ? 'No counts are waiting to be confirmed.' : stage === 'DISCREPANCY' ? 'Every count matches the book balance.' : 'Nothing in this list yet.'}
          </Empty>
        ) : (
          <div className="chk-table-wrap scroll-thin">
            <table className="tbl chk-table">
              <thead>
                <tr>
                  {ticking && <th className="chk-tick"><input type="checkbox" aria-label="Tick all" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setMany(rows.map((r) => r.id), e.target.checked)} /></th>}
                  <th>Rack & Bin</th>
                  <th>Material</th>
                  <th className="num">Book</th>
                  <th className="num">Counted</th>
                  {stage !== 'COUNTED' && <th className="num">Difference</th>}
                  {stage !== 'COUNTED' && <th className="chk-next" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const diff = r.discrepancyStatus === 'RESOLVED' ? null : r.difference;
                  return (
                    <tr key={r.id} className={clsx(sel.has(r.id) && 'selected')}>
                      {ticking && <td className="chk-tick"><input type="checkbox" aria-label={`Tick ${matNo(r.matCode)}`} checked={sel.has(r.id)} onClick={(e) => toggle(r.id, e.shiftKey)} readOnly /></td>}
                      <td className="mono chk-bin">{r.rackBin}</td>
                      <td className="chk-material">
                        <button className="chk-material-name" onClick={() => setHistory(r.id)} title="See every count of this material">{r.description}</button>
                        <span className="mono chk-material-code">{matNo(r.matCode)}</span>
                        {r.lastRemarks && <span className="chk-remark">Counter's note: {r.lastRemarks}</span>}
                      </td>
                      <td className="num">{fmtNum(r.bookQty)}</td>
                      <td className="num">
                        <span className="chk-counted">{fmtNum(stage === 'VERIFIED,ADJUSTED' ? r.finalQty ?? lastCount(r) : lastCount(r))}</span>
                        <span className="chk-attempt">{r.lastCounter ? `by ${r.lastCounter}` : ''}{r.attempts > 1 ? ` · ${ORDINAL[r.attempts] ?? `${r.attempts}th`} of ${maxAttempts}` : ''}</span>
                      </td>
                      {stage !== 'COUNTED' && (
                        <td className="num">
                          <span className={clsx('chk-diff', diff && (diff < 0 ? 'is-short' : 'is-over'))}>{diff ? fmtSigned(diff) : '—'}</span>
                          {!!diff && r.valueDifference !== null && <span className="chk-value">{fmtMoney(r.valueDifference, true)}</span>}
                        </td>
                      )}
                      {stage !== 'COUNTED' && (
                        <td className="chk-next">
                          {stage === 'DISCREPANCY'
                            ? open && can('discrepancy.resolve') && (
                              <Button size="sm" onClick={() => setResolve({ id: r.discrepancyId, sessionItemId: r.id, matCode: r.matCode, description: r.description, bookQty: r.bookQty, countedQty: r.finalQty ?? lastCount(r), difference: r.difference, unitPrice: r.unitPrice, attempts: r.attempts })}>Decide</Button>
                            )
                            : outcome(r)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {rows.length > 0 && <p className="chk-foot">Click a material's name to see every count of it.{ticking && ' Hold Shift to tick a range.'}</p>}

      <ConfirmDialog open={confirmAll} onClose={() => setConfirmAll(false)} loading={verify.isPending}
        title={`Confirm ${rows.length} count${rows.length === 1 ? '' : 's'}?`}
        description="Each of these counts matches the book balance. Once confirmed, they are final for this stock count."
        confirmLabel="Confirm" onConfirm={() => verify.mutate(rows.map((r) => r.id))} />
      <ItemHistoryModal itemId={history} onClose={() => setHistory(null)} />
      <ResolveModal disc={resolve} onClose={() => setResolve(null)} />
      <RecountModal items={recount} onClose={() => { setRecount(null); clear(); }} maxAttempts={maxAttempts} />
    </div>
  );
}
