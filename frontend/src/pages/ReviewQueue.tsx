import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { BookOpenCheck, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCounts } from '../components/CheckCounts';
import { Card, Empty, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import './ReviewQueue.css';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Check counts: choose a stock count with submitted counts, then confirm or decide on them in place. */
export default function ReviewQueue() {
  const sessions = useQuery({ queryKey: ['sessions', 'review-queue'], queryFn: () => api.get<any[]>('/sessions?status=ACTIVE,REVIEW,DRAFT'), refetchInterval: 30_000 });
  const withWork = (sessions.data ?? [])
    .filter((s) => s.counted + s.discrepancy + s.recount + s.pendingApproval > 0)
    .sort((a, b) => (b.counted + b.discrepancy) - (a.counted + a.discrepancy));
  const [id, setId] = useState<number | null>(null);
  useEffect(() => { if (!id && withWork.length) setId(withWork[0].id); }, [withWork, id]);
  const detail = useQuery({ queryKey: ['session', id], queryFn: () => api.get<any>(`/sessions/${id}`), enabled: !!id });

  return (
    <>
      <PageHeader title="Check counts" description="Choose a stock count. Confirm the counts that match the book balance, and decide what to do with the ones that don't." />
      {sessions.isLoading ? <Loading /> : !withWork.length ? (
        <Card><Empty icon={<BookOpenCheck className="size-5" />} title="Nothing to check">No submitted counts are waiting for you.</Empty></Card>
      ) : (
        <div className="cq">
          <nav className="cq-list" aria-label="Stock counts to check">
            {withWork.map((s) => {
              const todo = [s.counted && plural(s.counted, 'to confirm', 'to confirm'), s.discrepancy && plural(s.discrepancy, 'to decide', 'to decide')].filter(Boolean).join(' · ');
              const waiting = s.recount + s.pendingApproval;
              return (
                <button key={s.id} onClick={() => setId(s.id)} className={clsx('cq-item', id === s.id && 'is-on')} aria-current={id === s.id}>
                  <span className="cq-item-name">{s.name}</span>
                  <span className="cq-item-meta"><span className="mono">{s.code}</span> · {s.locationCode}</span>
                  <span className={clsx('cq-item-todo', !todo && 'is-quiet')}>{todo || `${waiting} waiting`}</span>
                </button>
              );
            })}
          </nav>
          <section className="cq-main">
            {detail.data ? (
              <>
                <div className="cq-head">
                  <div>
                    <h2 className="cq-title">{detail.data.name}</h2>
                    <p className="cq-sub"><span className="mono">{detail.data.code}</span> · {detail.data.locationCode} {detail.data.locationName ?? ''}</p>
                  </div>
                  <Link to={`/sessions/${detail.data.id}`} className="cq-open">Open stock count <ChevronRight className="size-4" /></Link>
                </div>
                <CheckCounts key={detail.data.id} s={detail.data} open={['DRAFT', 'ACTIVE', 'REVIEW'].includes(detail.data.status)} />
              </>
            ) : <Loading />}
          </section>
        </div>
      )}
    </>
  );
}
