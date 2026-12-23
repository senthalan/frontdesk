// The periods Insights can show, what each is compared with, and the columns
// of its charts. Charts always have twelve: months for a long period, weeks
// for a short one (14 days would be a single monthly bar). The period picked
// is highlighted in them, so the chart keeps its context.

import { DAY_MS, monthEnd, monthKey } from "./calendar";

export type PeriodKey = "14d" | "30d" | "60d" | "90d" | "6m" | "12m" | "all";

export const PERIODS: { key: PeriodKey; label: string; before: string; days: number | null }[] = [
  { key: "14d", label: "Last 14 days", before: "the 14 days before", days: 14 },
  { key: "30d", label: "Last 30 days", before: "the 30 days before", days: 30 },
  { key: "60d", label: "Last 60 days", before: "the 60 days before", days: 60 },
  { key: "90d", label: "Last 90 days", before: "the 90 days before", days: 90 },
  { key: "6m", label: "Last 6 months", before: "the 6 months before", days: 182 },
  { key: "12m", label: "Last 12 months", before: "the 12 months before", days: 365 },
  { key: "all", label: "All time", before: "", days: null },
];

export const COLUMNS = 12;
const WEEKLY_UP_TO = 60; // days

// From (inclusive) to (exclusive), in ms.
export type Span = { from: number; to: number };
export const within = (s: Span) => (t: number) => t >= s.from && t < s.to;

export type Column = Span & {
  label: string; // under the bar: "Nov", "17 Dec"
  name: string; // in a sentence: "November", "17 Dec to 23 Dec"
  inPeriod: boolean;
};

export type PeriodView = {
  key: PeriodKey;
  label: string;
  before: string;
  weekly: boolean;
  now: Span;
  // null for "all time", and when the data doesn't reach back far enough.
  prev: Span | null;
  columns: Column[];
};

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function dayLabel(t: number, timeZone: string): string {
  const [, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

// `firstAt`: the oldest thing in the data, so a comparison is never made with
// a period the data only partly covers.
export function periodView(key: PeriodKey, nowMs: number, timeZone: string, firstAt: number): PeriodView {
  const p = PERIODS.find((x) => x.key === key)!;
  const end = nowMs + 1;
  const now: Span = { from: p.days == null ? -Infinity : end - p.days * DAY_MS, to: end };
  const prev: Span | null = p.days == null || now.from - p.days * DAY_MS < firstAt ? null : { from: now.from - p.days * DAY_MS, to: now.from };
  const weekly = p.days != null && p.days <= WEEKLY_UP_TO;

  const columns: Column[] = [];
  // A column counts as in the period when at least half of it is.
  const covered = (s: Span) => (s.to - Math.max(s.from, now.from)) * 2 >= s.to - s.from;
  if (weekly) {
    // Seven-day steps back from now, so 14 days is exactly two of them. A week
    // starts partway through a day; it's named by its first whole day.
    for (let i = COLUMNS; i > 0; i--) {
      const s = { from: end - i * 7 * DAY_MS, to: end - (i - 1) * 7 * DAY_MS };
      const first = dayLabel(s.from + DAY_MS, timeZone);
      columns.push({ ...s, label: first, name: `${first} to ${dayLabel(s.to - 1, timeZone)}`, inPeriod: covered(s) });
    }
  } else {
    let [y, m] = monthKey(nowMs / 1000, timeZone).split("-").map(Number);
    const keys: string[] = [];
    for (let i = 0; i <= COLUMNS; i++) {
      keys.unshift(`${y}-${String(m).padStart(2, "0")}`);
      if (--m === 0) {
        m = 12;
        y--;
      }
    }
    for (let i = 1; i < keys.length; i++) {
      const s = { from: monthEnd(keys[i - 1], timeZone), to: monthEnd(keys[i], timeZone) };
      const at = Number(keys[i].slice(5)) - 1;
      columns.push({ ...s, label: MONTHS[at], name: MONTH_NAMES[at], inPeriod: covered(s) });
    }
  }
  return { key, label: p.label, before: p.before, weekly, now, prev, columns };
}

// The column to open on: the last full month, or the latest week.
export const startColumn = (v: PeriodView) => (v.weekly ? COLUMNS - 1 : COLUMNS - 2);
