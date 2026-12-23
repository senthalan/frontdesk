// Insights' chart: twelve columns (weeks or months), one bar or a pair in
// each, the value on top. The picked period is blue. Every column is a button
// that picks it, so the list beside the charts follows.

import type { Chart } from "../core/insight";
import type { Column } from "../core/periods";

const HEIGHT = 140;

export function ColumnChart({ chart, columns, picked, onPick }: { chart: Chart; columns: Column[]; picked: number; onPick: (i: number) => void }) {
  const px = (v: number) => (v <= 0 ? 0 : Math.max(2, Math.round((Math.min(v, chart.max) / chart.max) * HEIGHT)));
  return (
    <section className="min-w-0">
      <h2 className="text-lg font-semibold">{chart.title}</h2>
      <p className="text-sm text-muted">{chart.line}</p>
      <div className="mt-3 flex gap-1" role="group" aria-label={chart.title}>
        {chart.columns.map((c, i) => {
          const main = columns[i].inPeriod ? "bg-accent" : "bg-bar";
          // Taller than the scale (see chartMax): cut, with a gap near the top.
          const cut = c.values.some((v) => v != null && v > chart.max);
          return (
            <button
              key={i}
              onClick={() => onPick(i)}
              aria-pressed={picked === i}
              aria-label={`${columns[i].name}: ${c.alt}`}
              className="group flex-1 min-w-0 flex flex-col focus-visible:outline-offset-4"
            >
              <span className="w-full h-[172px] flex flex-col justify-end items-center border-b border-muted">
                <span className="mb-1 text-[10px] sm:text-[11px] font-semibold tabular-nums whitespace-nowrap">{c.text}</span>
                {cut && <span className={`w-full h-1.5 mb-[3px] rounded-t-[3px] ${main} ${c.few ? "opacity-40" : ""}`} />}
                <span className={`w-full flex items-end gap-0.5 ${c.few ? "opacity-40" : ""}`}>
                  {c.values.map((v, k) => (
                    <span key={k} className={`flex-1 rounded-t-[3px] ${k === 0 ? main : "bg-bar-2"}`} style={{ height: px(v ?? 0) }} />
                  ))}
                </span>
              </span>
              <span
                className={`w-full py-1 rounded-b text-[11px] sm:text-xs leading-tight ${
                  picked === i ? "bg-fg text-bg" : "text-muted group-hover:text-fg"
                }`}
              >
                {columns[i].label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
