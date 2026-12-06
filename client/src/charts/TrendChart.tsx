/**
 * Two-series line chart (reported vs resolved per day). One y-axis, recessive
 * grid, 2px lines, legend + direct end labels, crosshair tooltip on hover/focus.
 */
import { useMemo, useState } from "react";
import { useWidth } from "./useWidth";

export interface TrendSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

const H = 220;
const PAD = { top: 12, right: 96, bottom: 26, left: 36 };
const dayFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow * 4 >= v)! * pow;
  return step * 4;
}

export function TrendChart({ days, series }: { days: string[]; series: TrendSeries[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const max = useMemo(() => niceMax(Math.max(1, ...series.flatMap((s) => s.values))), [series]);
  const x = (i: number) => PAD.left + (days.length <= 1 ? innerW / 2 : (i / (days.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelIdx = days.length > 1 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [0];
  const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00`));

  // Keep end labels from overlapping.
  const ends = series.map((s) => ({ s, y: y(s.values.at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 16) ends[i]!.y = ends[i - 1]!.y + 16;

  function onMove(clientX: number, rect: DOMRect) {
    const px = clientX - rect.left - PAD.left;
    const i = Math.round((px / innerW) * (days.length - 1));
    setHover(Math.max(0, Math.min(days.length - 1, i)));
  }

  return (
    <div className="cp-chart" ref={ref}>
      <div className="cp-legend" aria-hidden="true">
        {series.map((s) => (
          <span key={s.key}>
            <i style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={`Reports per day: ${series.map((s) => `${s.label} ${s.values.reduce((a, b) => a + b, 0)} total`).join(", ")}`}
        tabIndex={0}
        onMouseMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(days.length - 1)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? days.length) - 1));
          if (e.key === "ArrowRight") setHover((h) => Math.min(days.length - 1, (h ?? -1) + 1));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={PAD.left + innerW} y1={y(t)} y2={y(t)} className="cp-chart__grid" />
            <text x={PAD.left - 8} y={y(t)} className="cp-chart__tick" textAnchor="end" dominantBaseline="middle">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {labelIdx.map((i) => (
          <text key={i} x={x(i)} y={H - 6} className="cp-chart__tick" textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>
            {fmtDay(days[i]!)}
          </text>
        ))}
        {series.map((s) => (
          <polyline key={s.key} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
        ))}
        {ends.map(({ s, y: ly }) => (
          <text key={s.key} x={PAD.left + innerW + 8} y={ly} className="cp-chart__label" dominantBaseline="middle">
            {s.label} {s.values.at(-1) ?? 0}
          </text>
        ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} className="cp-chart__cross" />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4} fill={s.color} stroke="var(--cp-surface-solid)" strokeWidth={2} />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="cp-tooltip" style={{ left: Math.min(width - 150, Math.max(0, x(hover) - 70)), top: 30 }} role="status">
          <strong>{fmtDay(days[hover]!)}</strong>
          {series.map((s) => (
            <span key={s.key}>
              <i style={{ background: s.color }} /> {s.label}: {s.values[hover] ?? 0}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
