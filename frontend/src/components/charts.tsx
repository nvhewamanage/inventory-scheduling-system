import { useState } from 'react';
import { fmtDate } from '../lib/format';

/* ------------------------------------------------------------------
 * Item-status segmented bar (part-to-whole for a count session).
 * Status hues are always paired with a text legend (never colour alone),
 * segments are separated by a 2px surface gap, hover shows exact values.
 * ------------------------------------------------------------------ */
export const ITEM_SEGMENTS = [
  { key: 'done', label: 'Verified / adjusted', color: 'var(--color-status-good)' },
  { key: 'awaiting', label: 'To verify', color: 'var(--color-series-2)' },
  { key: 'discrepancies', label: 'Discrepancy', color: 'var(--color-status-critical)' },
  { key: 'recounts', label: 'Recount', color: 'var(--color-status-warning)' },
  { key: 'assigned', label: 'Being counted', color: '#9dc8f7' },
  { key: 'unassigned', label: 'Unassigned', color: '#d5dae2' },
] as const;

export type SegmentData = Partial<Record<(typeof ITEM_SEGMENTS)[number]['key'], number>> & { total: number };

export function StatusBar({ data, height = 10 }: { data: SegmentData; height?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = data.total || 1;
  const segs = ITEM_SEGMENTS.map((s) => ({ ...s, v: data[s.key] ?? 0 })).filter((s) => s.v > 0);
  const h = segs.find((s) => s.key === hover);
  return (
    <div className="relative">
      <div className="flex w-full gap-[2px] overflow-hidden rounded-[4px] bg-zinc-100" style={{ height }}>
        {segs.map((s) => (
          <div
            key={s.key}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
            className="h-full transition-opacity first:rounded-l-[4px] last:rounded-r-[4px]"
            style={{ width: `${(s.v / total) * 100}%`, background: s.color, opacity: hover && hover !== s.key ? 0.45 : 1, minWidth: 3 }}
          />
        ))}
      </div>
      {h && (
        <div className="pointer-events-none absolute -top-9 left-1/2 z-20 -translate-x-1/2 rounded-md bg-ink-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow-lg">
          {h.label}: <b className="tabular-nums">{h.v.toLocaleString()}</b> ({Math.round((h.v / total) * 100)}%)
        </div>
      )}
    </div>
  );
}

export function StatusLegend({ only }: { only?: string[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-zinc-600">
      {ITEM_SEGMENTS.filter((s) => !only || only.includes(s.key)).map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------
 * Daily count activity: stacked bars, matched (series-1) + mismatched
 * (series-2) — a validated adjacent pair. One y-axis, recessive grid,
 * per-bar hover tooltip, legend for the two series.
 * ------------------------------------------------------------------ */
export function CountTrend({ data, days = 14 }: { data: { day: string; counts: number; mismatches: number }[]; days?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const map = new Map(data.map((d) => [new Date(d.day).toDateString(), d]));
  const series = Array.from({ length: days }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (days - 1 - i));
    const row = map.get(d.toDateString());
    return { date: d, matched: (row?.counts ?? 0) - (row?.mismatches ?? 0), mismatched: row?.mismatches ?? 0 };
  });
  const max = Math.max(4, ...series.map((s) => s.matched + s.mismatched));
  const nice = Math.ceil(max / 4) * 4;
  const W = 560, H = 180, padL = 34, padB = 22, padT = 8;
  const plotW = W - padL - 6, plotH = H - padB - padT;
  const bw = plotW / days;
  const barW = Math.max(6, Math.min(22, bw - 8));
  const y = (v: number) => padT + plotH - (v / nice) * plotH;
  const ticks = [0, nice / 4, nice / 2, (3 * nice) / 4, nice];
  const hov = hover !== null ? series[hover] : null;

  return (
    <div>
      <div className="mb-3 flex items-center gap-4 text-xs text-zinc-600">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-series-1" />Matched book balance</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-series-2" />Variance found</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Counts submitted per day, last 14 days">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - 6} y1={y(t)} y2={y(t)} stroke="#e5e8ee" strokeDasharray={t === 0 ? undefined : '2 3'} />
              <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" className="fill-zinc-400 text-[10px] tabular-nums">{t}</text>
            </g>
          ))}
          {series.map((s, i) => {
            const cx = padL + i * bw + bw / 2;
            const total = s.matched + s.mismatched;
            const yTop = y(total);
            const yMid = y(s.matched);
            return (
              <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={cx - bw / 2} y={padT} width={bw} height={plotH} fill={hover === i ? '#f1f5f9' : 'transparent'} />
                {s.matched > 0 && (
                  <path d={roundedTop(cx - barW / 2, yMid, barW, y(0) - yMid, s.mismatched > 0 ? 0 : 4)} fill="var(--color-series-1)" />
                )}
                {s.mismatched > 0 && (
                  <path d={roundedTop(cx - barW / 2, yTop, barW, Math.max(1, yMid - yTop - (s.matched > 0 ? 2 : 0)), 4)} fill="var(--color-series-2)" />
                )}
                {(i % 2 === days % 2 || days <= 7) && (
                  <text x={cx} y={H - 6} textAnchor="middle" className="fill-zinc-400 text-[10px]">
                    {s.date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hov && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-20 -translate-x-1/2 rounded-lg bg-ink-900 px-3 py-2 text-xs text-white shadow-xl"
            style={{ left: `${((padL + hover * bw + bw / 2) / W) * 100}%` }}
          >
            <div className="mb-1 font-medium">{fmtDate(hov.date)}</div>
            <div className="flex justify-between gap-4"><span className="text-zinc-300">Matched</span><b className="tabular-nums">{hov.matched}</b></div>
            <div className="flex justify-between gap-4"><span className="text-zinc-300">Variance</span><b className="tabular-nums">{hov.mismatched}</b></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Rect path with only the top corners rounded (data end), anchored to the baseline. */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Ring gauge for a single percentage headline. */
export function Ring({ value, size = 64, label }: { value: number | null; size?: number; label?: string }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className="relative" style={{ width: size, height: size }} title={label}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e5e8ee" strokeWidth="6" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-series-1)" strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[13px] font-semibold tabular-nums">{value === null ? '—' : `${Math.round(v)}%`}</span>
    </div>
  );
}
