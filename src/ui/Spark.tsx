import type { DeskConfig } from "../core/config";
import { groupKeys } from "../core/groups";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`;

// A small monthly bar sparkline for the Overview. Same colour rule as the
// Insights charts (colour follows the group; "all" is neutral); the values
// are in the title and the accessible label, and Insights has the full chart
// and table.
export function Spark({
  config,
  group,
  months,
  values,
  noun,
}: {
  config: DeskConfig;
  group: string;
  months: string[];
  values: number[];
  noun: string;
}) {
  const i = groupKeys(config).indexOf(group);
  const color = i >= 0 && i < 8 ? `var(--series-${i + 1})` : "var(--muted)";
  const max = Math.max(1, ...values);
  const bar = 7;
  const gap = 2;
  const h = 26;
  const w = values.length * (bar + gap) - gap;
  const text = months.map((m, k) => `${label(m)}: ${values[k]}`).join(", ");
  return (
    <svg width={w} height={h} role="img" aria-label={`${noun} per month — ${text}`} className="shrink-0">
      <title>{`${noun} per month\n${text}`}</title>
      {values.map((v, k) => {
        const bh = v ? Math.max(2, (v / max) * h) : 1;
        return <rect key={k} x={k * (bar + gap)} y={h - bh} width={bar} height={bh} rx={v ? 2 : 0} fill={v ? color : "var(--border)"} />;
      })}
    </svg>
  );
}
