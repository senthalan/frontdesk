// Merged-PR statistics over the full history (history.json), by group and
// by month. Groups use today's config, so a re-grouped author moves in the
// past too.

import { isBot } from "../../core/bots";
import { businessDaysBetween, monthKey } from "../../core/calendar";
import type { DeskConfig } from "../../core/config";
import { classifyAuthor, groupKeys } from "../../core/groups";
import { PERIODS, median, quantile, type Period } from "../../core/stats";
import { targetsOf } from "./derive";
import type { HistoryFile, HistoryRow } from "./files";

export type GroupStats = {
  merged: number;
  responded: number;
  medianFirstResponseH: number | null;
  p90FirstResponseH: number | null;
  medianTimeToMergeH: number | null;
  // Share of merged PRs whose first response came within the first-review
  // target (business days).
  withinTarget: number | null;
};

export type MonthRow = {
  month: string; // "2026-03"
  merged: Record<string, number>;
  medianFirstResponseH: Record<string, number | null>;
  responded: Record<string, number>;
};

export type Trends = {
  totalMerged: number;
  firstMergedAt: number | null;
  byGroup: Record<string, GroupStats>; // plus "all"
  months: MonthRow[];
};

export function computeTrends(
  history: HistoryFile,
  config: DeskConfig,
  now: number,
  period: Period,
  repo: string | null = null,
): Trends {
  const days = PERIODS.find((p) => p.key === period)?.days ?? null;
  const fromSec = days == null ? -Infinity : (now - days * 86_400_000) / 1000;
  const keys = groupKeys(config);
  const targets = targetsOf(config);
  const groupOf = new Map<string, string>();
  const group = (author: string) => {
    let g = groupOf.get(author);
    if (!g) {
      g = classifyAuthor(author, config).group;
      groupOf.set(author, g);
    }
    return g;
  };

  const acc: Record<string, { first: number[]; merge: number[]; within: number; merged: number }> = {};
  for (const k of ["all", ...keys]) acc[k] = { first: [], merge: [], within: 0, merged: 0 };
  const months = new Map<string, { merged: Record<string, number>; first: Record<string, number[]> }>();
  let total = 0;
  let firstMergedAt: number | null = null;

  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const [, , author, created, mergedAt, , firstAt] of h.rows) {
      if (isBot(author, config.bots)) continue;
      // With an earlier `now`, this is the figure as it was then.
      if (mergedAt > now / 1000) continue;
      total++;
      if (firstMergedAt == null || mergedAt < firstMergedAt) firstMergedAt = mergedAt;
      if (mergedAt < fromSec) continue;
      const g = group(author);
      const m = monthKey(mergedAt, config.calendar.timezone);
      let mrow = months.get(m);
      if (!mrow) months.set(m, (mrow = { merged: {}, first: {} }));
      mrow.merged[g] = (mrow.merged[g] ?? 0) + 1;
      const firstH = firstAt != null ? Math.max(0, firstAt - created) / 3600 : null;
      if (firstH != null) (mrow.first[g] ??= []).push(firstH);

      for (const k of ["all", g]) {
        const a = (acc[k] ??= { first: [], merge: [], within: 0, merged: 0 });
        a.merged++;
        a.merge.push(Math.max(0, mergedAt - created) / 3600);
        if (firstH != null) {
          a.first.push(firstH);
          if (businessDaysBetween(created * 1000, firstAt! * 1000, config.calendar) <= targets.firstReview) a.within++;
        }
      }
    }
  }

  const byGroup: Record<string, GroupStats> = {};
  for (const [k, a] of Object.entries(acc)) {
    const first = a.first.sort((x, y) => x - y);
    byGroup[k] = {
      merged: a.merged,
      responded: first.length,
      medianFirstResponseH: quantile(first, 0.5),
      p90FirstResponseH: quantile(first, 0.9),
      medianTimeToMergeH: median(a.merge),
      withinTarget: a.merged ? a.within / a.merged : null,
    };
  }

  const monthRows: MonthRow[] = Array.from(months.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, r]) => ({
      month,
      merged: r.merged,
      responded: Object.fromEntries(Object.entries(r.first).map(([g, xs]) => [g, xs.length])),
      medianFirstResponseH: Object.fromEntries(Object.entries(r.first).map(([g, xs]) => [g, median(xs)])),
    }));

  return { totalMerged: total, firstMergedAt, byGroup, months: monthRows };
}

export type MonthPr = {
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  group: string;
  createdAt: number; // Unix seconds
  mergedAt: number;
  mergedBy: string | null;
  firstResponseH: number | null;
  timeToMergeH: number;
};

function toMonthPr(repo: string, row: HistoryRow, group: string): MonthPr {
  const [number, title, author, created, mergedAt, mergedBy, firstAt] = row;
  return {
    repo,
    number,
    title,
    url: `https://github.com/${repo}/pull/${number}`,
    author,
    group,
    createdAt: created,
    mergedAt,
    mergedBy,
    firstResponseH: firstAt != null ? Math.max(0, firstAt - created) / 3600 : null,
    timeToMergeH: Math.max(0, mergedAt - created) / 3600,
  };
}

// Merged PRs for one calendar month (in the business timezone), newest first.
// `group` is a group key, "community", or "all".
export function mergedInMonth(
  history: HistoryFile,
  config: DeskConfig,
  month: string,
  group: string,
  repo: string | null = null,
): MonthPr[] {
  const out: MonthPr[] = [];
  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const row of h.rows) {
      const author = row[2];
      if (isBot(author, config.bots)) continue;
      if (monthKey(row[4], config.calendar.timezone) !== month) continue;
      const g = classifyAuthor(author, config).group;
      if (group !== "all" && g !== group) continue;
      out.push(toMonthPr(r, row, g));
    }
  }
  return out.sort((a, b) => b.mergedAt - a.mergedAt);
}

// Every merged PR by one author, newest first.
export function mergedByAuthor(history: HistoryFile, config: DeskConfig, login: string, repo: string | null = null): MonthPr[] {
  const l = login.toLowerCase();
  const g = classifyAuthor(login, config).group;
  const out: MonthPr[] = [];
  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const row of h.rows) if (row[2].toLowerCase() === l) out.push(toMonthPr(r, row, g));
  }
  return out.sort((a, b) => b.mergedAt - a.mergedAt);
}

// One merged PR by id ("owner/name#n"), for a link to a PR that has since merged.
export function findMerged(history: HistoryFile, config: DeskConfig, id: string): MonthPr | null {
  const [repo, number] = id.split("#");
  const row = history.repos[repo]?.rows.find((r) => r[0] === Number(number));
  return row && !isBot(row[2], config.bots) ? toMonthPr(repo, row, classifyAuthor(row[2], config).group) : null;
}
