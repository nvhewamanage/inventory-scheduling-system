import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { BookOpenCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Card, Empty, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { Review } from './SessionDetail';

/** Verification queue: pick an open session with submitted counts, then review in place. */
export default function ReviewQueue() {
  const sessions = useQuery({ queryKey: ['sessions', 'review-queue'], queryFn: () => api.get<any[]>('/sessions?status=ACTIVE,REVIEW,DRAFT'), refetchInterval: 30_000 });
  const withWork = (sessions.data ?? []).filter((s) => s.counted + s.discrepancy + s.recount + s.pendingApproval > 0);
  const [id, setId] = useState<number | null>(null);
  useEffect(() => { if (!id && withWork.length) setId(withWork[0].id); }, [withWork, id]);
  const detail = useQuery({ queryKey: ['session', id], queryFn: () => api.get<any>(`/sessions/${id}`), enabled: !!id });

  return (
    <>
      <PageHeader eyebrow="Operations" title="Review queue" description="Verify matched counts, request recounts and resolve discrepancies, one session at a time." />
      {sessions.isLoading ? <Loading /> : !withWork.length ? (
        <Card><Empty icon={<BookOpenCheck className="size-5" />} title="Queue is clear">No submitted counts are waiting for review.</Empty></Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[280px_1fr]">
          <div className="space-y-2">
            {withWork.map((s) => (
              <button key={s.id} onClick={() => setId(s.id)} className={clsx('card w-full p-3.5 text-left transition', id === s.id ? 'border-brand-500 ring-2 ring-brand-100' : 'hover:border-zinc-300')}>
                <div className="flex items-center justify-between"><span className="mono text-xs text-zinc-500">{s.code}</span><Badge>{s.locationCode}</Badge></div>
                <div className="mt-1 text-sm font-medium">{s.name}</div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11.5px]">
                  {s.counted > 0 && <Badge tone="violet">{s.counted} to verify</Badge>}
                  {s.discrepancy > 0 && <Badge tone="critical">{s.discrepancy} discrepancies</Badge>}
                  {s.recount > 0 && <Badge tone="warning">{s.recount} recount</Badge>}
                  {s.pendingApproval > 0 && <Badge tone="serious">{s.pendingApproval} approval</Badge>}
                </div>
              </button>
            ))}
          </div>
          <div className="min-w-0">{detail.data ? <Review key={detail.data.id} s={detail.data} open={['DRAFT', 'ACTIVE', 'REVIEW'].includes(detail.data.status)} /> : <Loading />}</div>
        </div>
      )}
    </>
  );
}
