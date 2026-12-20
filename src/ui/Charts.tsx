// Shared Trends charts: stacked monthly bars and per-group median lines.
// Used by the pull request, issue and discussion subjects alike, so all three
// follow the same rules (see AGENTS.md → Charts): colour follows the group,
// one y-axis, bars ≤ 24 px with a 4 px rounded top and 2 px gaps, 2 px lines,
// legend plus direct labels, hover tooltips.

import { useEffect, useRef, useState } from "react";
import type { PrDeskConfig } from "../core/config";
import { groupKeys, groupLabel } from "../core/groups";
import { PERIODS, type Period } from "../core/stats";
import { formatHours, formatSpan } from "./Parts";

// Color follows the group, never its rank: community is slot 1, then groups
// in config order. Past eight, groups share a neutral.
export function seriesColor(config: PrDeskConfig, key: string): string {
  const i = groupKeys(config).indexOf(key);
  return i >= 0 && i < 8 ? `var(--series-${i + 1})` : "var(--muted)";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (m: string, withYear = false) => {
  const [y, mo] = m.split("-");
  return `${MONTHS[Number(mo) - 1]}${withYear ? ` ${y}` : ""}`;
};

export function pct(v: number | null) {
  return v == null ? "—" : `${Math.round(v * 100)}%`;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref as React.RefObject<T>, w];
}

// 0 and 4–5 "nice" ticks up to at least `max`.
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Number(v.toPrecision(6)));
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export type Series = { key: string; label: string; color: string };
type Row = { label: string; value: string; color?: string };

const PAD = { top: 12, right: 64, bottom: 28, left: 44 };
const H = 220;

function Tooltip({ x, width, title, rows }: { x: number; width: number; title: string; rows: Row[] }) {
  const left = Math.min(Math.max(x + 12, 0), width - 190);
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 z-10 w-[180px] rounded border border-border bg-panel px-3 py-2 text-xs shadow-lg"
      style={{ left }}
    >
      <div className="mb-1 text-muted">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-muted">
            {r.color && <span className="inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <strong className="font-semibold text-fg">{r.value}</strong>
        </div>
      ))}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

type Selectable = { selected: string | null; onSelect: (month: string) => void };

export type CountMonth = { month: string; values: Record<string, number> };

// Counts per month, stacked by group. `yMax` lets two charts share a scale;
// `extraRows` adds lines under the per-group rows in the tooltip.
export function StackedMonthChart({
  months,
  series,
  selected,
  onSelect,
  ariaLabel,
  noun,
  yMax: sharedMax,
  extraRows,
}: {
  months: CountMonth[];
  series: Series[];
  ariaLabel: string;
  // For the per-bar label, e.g. "merged" → "12 merged. Show these."
  noun: string;
  yMax?: number;
  extraRows?: (month: string) => Row[];
} & Selectable) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const totals = months.map((m) => series.reduce((n, s) => n + (m.values[s.key] ?? 0), 0));
  const ticks = niceTicks(Math.max(1, sharedMax ?? 0, ...totals));
  const yMax = ticks[ticks.length - 1];
  const band = plotW / Math.max(1, months.length);
  const barW = Math.max(4, Math.min(24, band * 0.6));
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const labelEvery = Math.ceil(months.length / Math.max(1, Math.floor(plotW / 48)));

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={H} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--axis)" : "var(--grid)"} strokeWidth={1} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)">{t}</text>
          </g>
        ))}
        {months.map((m, i) => {
          const cx = PAD.left + band * i + band / 2;
          let base = 0;
          const segs = series.filter((s) => (m.values[s.key] ?? 0) > 0);
          return (
            <g key={m.month} opacity={(hover != null ? hover === i : selected == null || selected === m.month) ? 1 : 0.45}>
              {segs.map((s, j) => {
                const v = m.values[s.key] ?? 0;
                const top = y(base + v);
                // 2px surface gap between stacked segments.
                const bottom = y(base) - (j > 0 ? 2 : 0);
                base += v;
                const h = Math.max(0, bottom - top);
                const isTop = j === segs.length - 1;
                const r = isTop ? Math.min(4, h, barW / 2) : 0;
                const x0 = cx - barW / 2;
                const d = `M${x0},${bottom} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${bottom} Z`;
                return <path key={s.key} d={d} fill={s.color} />;
              })}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {monthLabel(m.month, i === 0 || m.month.endsWith("-01"))}
                </text>
              )}
              <rect
                x={PAD.left + band * i}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-pressed={selected === m.month}
                aria-label={`${monthLabel(m.month, true)}: ${totals[i]} ${noun}. Show these.`}
                style={{ cursor: "pointer" }}
                onClick={() => onSelect(m.month)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(m.month);
                  }
                }}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hover != null && months[hover] && (
        <Tooltip
          x={PAD.left + band * hover + band / 2}
          width={width}
          title={monthLabel(months[hover].month, true)}
          rows={[
            ...series.map((s) => ({ label: s.label, value: String(months[hover].values[s.key] ?? 0), color: s.color })),
            ...(series.length > 1 ? [{ label: "Total", value: String(totals[hover]) }] : []),
            ...(extraRows?.(months[hover].month) ?? []),
          ]}
        />
      )}
    </div>
  );
}

export type MedianMonth = { month: string; median: Record<string, number | null>; n: Record<string, number> };

// A median per month and group. Values are hours (PRs) or business days
// (issues, discussions); either way the axis is in days.
export function MedianLineChart({
  months,
  series,
  selected,
  onSelect,
  ariaLabel,
  unit,
}: {
  months: MedianMonth[];
  series: Series[];
  ariaLabel: string;
  unit: "hours" | "days";
} & Selectable) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const val = (i: number, k: string) => {
    const v = months[i]?.median[k];
    return v == null ? null : unit === "hours" ? v / 24 : v;
  };
  const fmt = (v: number | null) => (unit === "hours" ? formatHours(v) : formatSpan(v));
  const maxV = Math.max(0.1, ...months.flatMap((_, i) => series.map((s) => val(i, s.key) ?? 0)));
  const ticks = niceTicks(maxV);
  const yMax = ticks[ticks.length - 1];
  const step = plotW / Math.max(1, months.length);
  const x = (i: number) => PAD.left + step * i + step / 2;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const labelEvery = Math.ceil(months.length / Math.max(1, Math.floor(plotW / 48)));

  return (
    <div ref={ref} className="relative">
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={ariaLabel}
        style={{ cursor: "pointer" }}
        onClick={() => hover != null && months[hover] && onSelect(months[hover].month)}
        onPointerMove={(e) => {
          const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const i = Math.floor((e.clientX - box.left - PAD.left) / step);
          setHover(i >= 0 && i < months.length ? i : null);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--axis)" : "var(--grid)"} strokeWidth={1} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)">{t}d</text>
          </g>
        ))}
        {months.map((m, i) =>
          i % labelEvery === 0 ? (
            <text key={m.month} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {monthLabel(m.month, i === 0 || m.month.endsWith("-01"))}
            </text>
          ) : null,
        )}
        {(() => {
          const si = months.findIndex((m) => m.month === selected);
          return si >= 0 ? <line x1={x(si)} x2={x(si)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeWidth={1} /> : null;
        })()}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--axis)" strokeWidth={1} />}
        {(() => {
          // Direct labels at each line's last point, pushed apart vertically
          // so lines that end close together stay readable.
          if (series.length < 2) return null;
          const labels = series
            .map((s) => {
              let last = -1;
              months.forEach((_, i) => val(i, s.key) != null && (last = i));
              return last < 0 ? null : { s, x: x(last) + 9, y: y(val(last, s.key)!) };
            })
            .filter((l): l is { s: Series; x: number; y: number } => !!l)
            .sort((a, b) => a.y - b.y);
          for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 13);
          return labels.map((l) => (
            <text key={l.s.key} x={l.x} y={l.y} dy="0.32em" fontSize={11} fill="var(--fg)">{l.s.label}</text>
          ));
        })()}
        {series.map((s) => {
          // Break the line at months with no data for this group.
          const segments: string[] = [];
          let cur = "";
          months.forEach((_, i) => {
            const v = val(i, s.key);
            if (v == null) {
              if (cur) segments.push(cur);
              cur = "";
            } else cur += `${cur ? "L" : "M"}${x(i)},${y(v)}`;
          });
          if (cur) segments.push(cur);
          return (
            <g key={s.key}>
              {segments.map((d, j) => (
                <path key={j} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {months.map((_, i) => {
                const v = val(i, s.key);
                return v == null ? null : (
                  <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 3.5} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
                );
              })}
            </g>
          );
        })}
      </svg>
      {hover != null && months[hover] && (
        <Tooltip
          x={x(hover)}
          width={width}
          title={`${monthLabel(months[hover].month, true)} · median`}
          rows={series.map((s) => ({
            label: `${s.label} (${months[hover].n[s.key] ?? 0})`,
            value: fmt(months[hover].median[s.key] ?? null),
            color: s.color,
          }))}
        />
      )}
    </div>
  );
}

export function Tile({ label, value, sub, hint }: { label: string; value: string; sub?: string; hint?: string }) {
  return (
    <div title={hint} className="rounded border border-border bg-panel px-3 py-2.5">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-2xl font-semibold mt-0.5">{value}</div>
      {sub && <div className="text-xs mt-0.5 text-muted">{sub}</div>}
    </div>
  );
}

// A chart card: title, legend, a one-line explanation, then the chart or an
// empty message.
export function ChartCard({
  title,
  hint,
  series,
  empty,
  children,
}: {
  title: string;
  hint: string;
  series: Series[];
  empty: string | null;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-panel border border-border rounded p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Legend series={series} />
      </div>
      <p className="text-xs text-muted mb-2">{hint}</p>
      {empty ? <p className="text-sm text-muted py-8 text-center">{empty}</p> : children}
    </section>
  );
}

// Series for the group tab: every group for "all", else just that one.
export function groupSeries(config: PrDeskConfig, group: string): { all: Series[]; series: Series[] } {
  const all = groupKeys(config).map((k) => ({ key: k, label: groupLabel(config, k), color: seriesColor(config, k) }));
  return { all, series: group === "all" ? all : all.filter((s) => s.key === group) };
}

export function PeriodPicker({ period, onPeriod, note }: { period: Period; onPeriod: (p: Period) => void; note?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded border border-border overflow-hidden" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            onClick={() => onPeriod(p.key)}
            aria-pressed={period === p.key}
            className={`px-3 py-1.5 text-sm ${period === p.key ? "bg-panel text-fg" : "text-muted hover:text-fg"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {note && <span className="text-xs text-muted">{note}</span>}
    </div>
  );
}

// A small segmented control (issue kind, discussion category).
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted">{label}</span>
      <div className="inline-flex flex-wrap rounded border border-border overflow-hidden" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            aria-pressed={value === o.key}
            className={`px-2.5 py-1 text-xs border-l border-border first:border-l-0 ${value === o.key ? "bg-panel text-fg font-medium" : "text-muted hover:text-fg"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
