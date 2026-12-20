// Small statistics and the Trends periods, shared by every subject.

export type Period = "90d" | "6m" | "12m" | "all";

export const PERIODS: { key: Period; label: string; days: number | null }[] = [
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "6m", label: "Last 6 months", days: 182 },
  { key: "12m", label: "Last 12 months", days: 365 },
  { key: "all", label: "All time", days: null },
];

export function quantile(sorted: number[], q: number): number | null {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
}

export const median = (xs: number[]) => quantile(xs.slice().sort((a, b) => a - b), 0.5);

export function periodStartSec(now: number, period: Period): number {
  const days = PERIODS.find((p) => p.key === period)?.days ?? null;
  return days == null ? -Infinity : (now - days * 86_400_000) / 1000;
}


export const sec = (iso: string) => Date.parse(iso) / 1000;

export const add = (r: Record<string, number>, k: string, n = 1) => (r[k] = (r[k] ?? 0) + n);
export const medianOrNull = (xs: number[] | undefined) => (xs?.length ? median(xs) : null);

export function bucketMedians(b: Record<string, number[]>) {
  return {
    median: Object.fromEntries(Object.entries(b).map(([k, xs]) => [k, medianOrNull(xs)])),
    n: Object.fromEntries(Object.entries(b).map(([k, xs]) => [k, xs.length])),
  };
}


// The usual median (mean of the two middle values). `median` above is the
// upper middle value, kept for the PR figures it has always produced.
export function middleMedian(values: number[]): number | null {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
