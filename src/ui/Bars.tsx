// The Overview's small bar chart: one series, a value on every bar, the latest
// one highlighted. (Insights' charts, with groups and tooltips, are in Charts.)

export function Bars({ title, line, bars, max, gap }: { title: string; line: string; bars: { label: string; value: number | null; text: string }[]; max: number; gap: string }) {
  const last = bars.length - 1;
  return (
    <section className="min-w-0">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted">{line}</p>
      <div
        role="img"
        aria-label={`${title}. ${bars.map((b) => `${b.label}: ${b.text}`).join(", ")}`}
        className="mt-3 h-48 flex items-end border-b border-muted"
        style={{ gap }}
      >
        {bars.map((b, i) => (
          <div key={b.label} className="flex-1 min-w-0 text-center">
            <div className="mb-1 text-[11px] sm:text-xs font-semibold tabular-nums">{b.text}</div>
            <div className={`rounded-t ${i === last ? "bg-accent" : "bg-bar"}`} style={{ height: Math.round(((b.value ?? 0) / Math.max(1e-9, max)) * 160) }} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex" style={{ gap }}>
        {bars.map((b) => (
          <span key={b.label} className="flex-1 min-w-0 text-center text-[11px] sm:text-xs text-muted">{b.label}</span>
        ))}
      </div>
    </section>
  );
}
