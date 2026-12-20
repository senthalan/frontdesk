// Business days and calendar months in the configured timezone. Pure; used
// by every subject for wait times, ages and monthly buckets.

import type { CalendarConfig } from "./config";
import { WEEKDAYS } from "./constants";

export const DAY_MS = 86_400_000;
const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

// Milliseconds east of UTC for `timeZone` at instant `ms`.
function tzOffsetMs(ms: number, timeZone: string): number {
  let f = offsetFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    offsetFormatters.set(timeZone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(ms))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// Parsed weekend and holiday sets, per calendar object (configs are parsed
// once, so this is effectively one entry).
const parsed = new WeakMap<CalendarConfig, { weekend: Set<number>; holidays: Set<number> }>();

function sets(cal: CalendarConfig) {
  let p = parsed.get(cal);
  if (!p) {
    p = {
      // Monday-first index, matching the loop below.
      weekend: new Set(cal.weekend.map((d) => WEEKDAYS.indexOf(d))),
      // Days since the epoch, like the loop's `day`.
      holidays: new Set(cal.holidays.map((h) => Math.floor(Date.parse(`${h}T00:00:00Z`) / DAY_MS))),
    };
    parsed.set(cal, p);
  }
  return p;
}

/**
 * Elapsed days between two instants with weekend days and holidays removed.
 * Both are whole local days in `timezone`. One UTC offset is used for the
 * whole span; a DST shift moves the result by at most an hour.
 */
export function businessDaysBetween(fromMs: number, toMs: number, cal: CalendarConfig): number {
  if (toMs <= fromMs) return 0;
  let off = 0;
  try {
    off = tzOffsetMs(toMs, cal.timezone);
  } catch {
    off = 0;
  }
  const { weekend, holidays } = sets(cal);
  const a = fromMs + off;
  const b = toMs + off;
  let total = 0;
  for (let day = Math.floor(a / DAY_MS); day * DAY_MS < b; day++) {
    // 1970-01-01 was a Thursday → Monday-first index 3.
    const dow = (((day + 3) % 7) + 7) % 7;
    if (weekend.has(dow) || holidays.has(day)) continue;
    const start = day * DAY_MS;
    total += Math.min(b, start + DAY_MS) - Math.max(a, start);
  }
  return total / DAY_MS;
}

const monthFormatters = new Map<string, Intl.DateTimeFormat>();

export function monthKey(sec: number, timeZone: string): string {
  let f = monthFormatters.get(timeZone);
  // en-CA formats as YYYY-MM.
  if (!f) monthFormatters.set(timeZone, (f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" })));
  return f.format(new Date(sec * 1000)).slice(0, 7);
}

// Every month from the first to the last key, so charts have no gaps.
export function monthRange(keys: Iterable<string>): string[] {
  const sorted = [...new Set(keys)].sort();
  if (!sorted.length) return [];
  const out: string[] = [];
  let [y, m] = sorted[0].split("-").map(Number);
  const last = sorted[sorted.length - 1];
  for (let guard = 0; guard < 600; guard++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    out.push(k);
    if (k >= last) break;
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

