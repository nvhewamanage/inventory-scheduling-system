import clsx from 'clsx';
import { useState } from 'react';
import { fmtDate } from '../lib/format';
import './charts.css';

/* ------------------------------------------------------------------
 * Bar split by item status, showing how far a stock count has got.
 * The colours always come with a text legend, there's a 2px gap between
 * parts, and hovering shows the exact numbers.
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
    <div className="status-bar">
      <div className="status-bar-track" style={{ height }}>
        {segs.map((s) => (
          <div
            key={s.key}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
            className={clsx('status-bar-segment', hover && hover !== s.key && 'is-dim')}
            style={{ width: `${(s.v / total) * 100}%`, background: s.color }}
          />
        ))}
      </div>
      {h && (
        <div className="chart-tooltip">
          {h.label}: <b className="tabular-nums">{h.v.toLocaleString()}</b> ({Math.round((h.v / total) * 100)}%)
        </div>
      )}
    </div>
  );
}

export function StatusLegend({ only }: { only?: string[] }) {
  return (
    <div className="chart-legend">
      {ITEM_SEGMENTS.filter((s) => !only || only.includes(s.key)).map((s) => (
        <span key={s.key} className="chart-legend-item">
          <span className="chart-swatch" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------
 * Counts per day as stacked bars: blue for counts that matched the book,
 * red for ones that didn't. One axis, a faint grid, a tooltip on each bar
 * and a legend for the two colours.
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
      <div className="trend-legend">
        <span className="chart-legend-item"><span className="chart-swatch series-2" />Matched book balance</span>
        <span className="chart-legend-item"><span className="chart-swatch series-1" />Variance found</span>
      </div>
      <div className="trend-plot">
        <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg" role="img" aria-label="Counts submitted per day, last 14 days">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - 6} y1={y(t)} y2={y(t)} stroke="#e5e8ee" strokeDasharray={t === 0 ? undefined : '2 3'} />
              <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" className="trend-axis-label">{t}</text>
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
                  <path d={roundedTop(cx - barW / 2, yMid, barW, y(0) - yMid, s.mismatched > 0 ? 0 : 4)} fill="var(--color-series-2)" />
                )}
                {s.mismatched > 0 && (
                  <path d={roundedTop(cx - barW / 2, yTop, barW, Math.max(1, yMid - yTop - (s.matched > 0 ? 2 : 0)), 4)} fill="var(--color-series-1)" />
                )}
                {(i % 2 === days % 2 || days <= 7) && (
                  <text x={cx} y={H - 6} textAnchor="middle" className="trend-axis-label">
                    {s.date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hov && hover !== null && (
          <div
            className="trend-tooltip"
            style={{ left: `${((padL + hover * bw + bw / 2) / W) * 100}%` }}
          >
            <div className="trend-tooltip-date">{fmtDate(hov.date)}</div>
            <div className="trend-tooltip-row"><span className="trend-tooltip-key">Matched</span><b className="tabular-nums">{hov.matched}</b></div>
            <div className="trend-tooltip-row"><span className="trend-tooltip-key">Variance</span><b className="tabular-nums">{hov.mismatched}</b></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A bar shape with only its top corners rounded, sitting on the baseline. */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/* ------------------------------------------------------------------
 * Donut for splitting one total. Hovering a slice puts its number in the
 * middle, and the legend lists label, value and share for every slice.
 * ------------------------------------------------------------------ */
export function Donut({ data, centerLabel, size = 184 }: { data: { key: string; label: string; value: number; color: string }[]; centerLabel: string; size?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const stroke = 22;
  const r = size / 2 - stroke / 2 - 2;
  const c = 2 * Math.PI * r;
  const gap = data.filter((d) => d.value > 0).length > 1 ? 2.5 : 0;
  let offset = 0;
  const arcs = data.filter((d) => d.value > 0).map((d) => {
    const len = (d.value / total) * c;
    const arc = { ...d, dash: Math.max(0.5, len - gap), offset };
    offset += len;
    return arc;
  });
  const h = data.find((d) => d.key === hover);
  return (
    <div className="donut">
      <div className="donut-chart" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="donut-svg" role="img" aria-label={`${centerLabel}: ${total}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f1f3" strokeWidth={stroke} />
          {arcs.map((a) => (
            <circle key={a.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={a.color} strokeWidth={hover === a.key ? stroke + 4 : stroke}
              strokeDasharray={`${a.dash} ${c - a.dash}`} strokeDashoffset={-a.offset}
              className={clsx('donut-arc', hover && hover !== a.key && 'is-dim')}
              onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)} />
          ))}
        </svg>
        <div className="donut-center">
          <div>
            <div className="donut-total">{(h ? h.value : total).toLocaleString()}</div>
            <div className="donut-caption">{h ? h.label : centerLabel}</div>
          </div>
        </div>
      </div>
      <ul className="donut-legend">
        {data.map((d) => (
          <li key={d.key} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)}
            className={clsx('donut-legend-row', hover === d.key && 'is-hover')}>
            <span className="chart-swatch" style={{ background: d.color }} />
            <span className="donut-legend-label">{d.label}</span>
            <span className="donut-legend-value">{d.value.toLocaleString()}</span>
            <span className="donut-legend-share">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------
 * Horizontal bars, one row each, with the value written at the end of the
 * bar. Hovering shows the detail line.
 * ------------------------------------------------------------------ */
export function HBars({ rows, max, format = (v) => v.toLocaleString(), color = 'var(--color-series-1)', empty = 'No data' }: {
  rows: { key: string; label: string; sub?: string; value: number; detail?: string }[]; max?: number; format?: (v: number) => string; color?: string; empty?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <div className="hbars-empty">{empty}</div>;
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.key} onMouseEnter={() => setHover(r.key)} onMouseLeave={() => setHover(null)} className="hbar">
          <div className="hbar-head">
            <span className="hbar-label"><span className="hbar-name">{r.label}</span>{r.sub && <span className="hbar-sub"> · {r.sub}</span>}</span>
            <span className="hbar-value">{format(r.value)}</span>
          </div>
          <div className="hbar-track">
            <div className={clsx('hbar-fill', hover && hover !== r.key && 'is-dim')} style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / top) * 100)}%`, background: color }} />
          </div>
          {hover === r.key && r.detail && (
            <div className="chart-tooltip">{r.detail}</div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A ring showing one percentage. */
export function Ring({ value, size = 64, label }: { value: number | null; size?: number; label?: string }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className="gauge" style={{ width: size, height: size }} title={label}>
      <svg width={size} height={size} className="gauge-svg">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e5e8ee" strokeWidth="6" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-series-1)" strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <span className="gauge-value">{value === null ? '—' : `${Math.round(v)}%`}</span>
    </div>
  );
}
