// Numbers in words, shared by the pages and the wording rules (no React here,
// so the tests and the sync can use it).

import type { CalendarConfig } from "./config";

export const num = (n: number) => n.toLocaleString("en");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const pct = (x: number) => Math.round(x * 100);
export const pctText = (x: number | null) => (x == null ? "–" : `${pct(x)}%`);

// One decimal below ten, none above, so "1.4 days" but "23 hours".
const tidy = (n: number) => (n < 9.95 ? +n.toFixed(1) : Math.round(n));

// Elapsed hours: "7.4 hours", "1.4 days".
export function durationText(h: number | null): string {
  if (h == null) return "–";
  if (h < 0.95) return "under an hour";
  return h < 23.5 ? plural(tidy(h), "hour") : plural(tidy(h / 24), "day");
}

// Business days: "3 hours" below one, else "9.4 days".
export function daysText(d: number | null): string {
  if (d == null) return "–";
  return d < 0.98 ? durationText(d * 24) : plural(tidy(d), "day");
}

// For the top of a narrow bar: "7h", "1.4d".
export const shortHours = (h: number) => (h < 23.5 ? `${Math.max(1, Math.round(h))}h` : `${tidy(h / 24)}d`);
export const shortDays = (d: number) => (d < 0.98 ? shortHours(d * 24) : `${tidy(d)}d`);

const DAY_NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const listText = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0] ?? "");

// What a business day leaves out: "Saturday and Sunday", "" when nothing.
export const daysOffText = (cal: CalendarConfig) =>
  listText([...cal.weekend.map((d) => DAY_NAMES[d]), ...(cal.holidays.length ? [plural(cal.holidays.length, "listed holiday")] : [])]);
