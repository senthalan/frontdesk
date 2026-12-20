// Merged-PR statistics over the full history (history.json), by group and
// by month. Groups use today's config, so a re-grouped author moves in the
// past too.

import { isBot } from "./bots";
import type { PrDeskConfig } from "./config";
import { COMMUNITY, businessDaysBetween, classifyAuthor } from "./derive";
import type { HistoryFile, HistoryRow } from "./snapshot";
import type { IssueItem, KindTab } from "./issues";
import type { DiscussionItem } from "./discussions";

export type Period = "90d" | "6m" | "12m" | "all";

export const PERIODS: { key: Period; label: string; days: number | null }[] = [
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "6m", label: "Last 6 months", days: 182 },
  { key: "12m", label: "Last 12 months", days: 365 },
  { key: "all", label: "All time", days: null },
];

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

function quantile(sorted: number[], q: number): number | null {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
}

const median = (xs: number[]) => quantile(xs.slice().sort((a, b) => a - b), 0.5);

const monthFormatters = new Map<string, Intl.DateTimeFormat>();

export function monthKey(sec: number, timeZone: string): string {
  let f = monthFormatters.get(timeZone);
  // en-CA formats as YYYY-MM.
  if (!f) monthFormatters.set(timeZone, (f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" })));
  return f.format(new Date(sec * 1000)).slice(0, 7);
}

export function groupKeys(config: PrDeskConfig): string[] {
  return [COMMUNITY, ...config.groups.map((g) => g.key)];
}

export function computeTrends(
  history: HistoryFile,
  config: PrDeskConfig,
  now: number,
  period: Period,
  repo: string | null = null,
): Trends {
  const days = PERIODS.find((p) => p.key === period)?.days ?? null;
  const fromSec = days == null ? -Infinity : (now - days * 86_400_000) / 1000;
  const keys = groupKeys(config);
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
      total++;
      if (firstMergedAt == null || mergedAt < firstMergedAt) firstMergedAt = mergedAt;
      if (mergedAt < fromSec) continue;
      const g = group(author);
      const m = monthKey(mergedAt, config.businessDays.timezone);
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
          if (businessDaysBetween(created * 1000, firstAt! * 1000, config.businessDays) <= config.targets.firstReviewDays) a.within++;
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
  config: PrDeskConfig,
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
      if (monthKey(row[4], config.businessDays.timezone) !== month) continue;
      const g = classifyAuthor(author, config).group;
      if (group !== "all" && g !== group) continue;
      out.push(toMonthPr(r, row, g));
    }
  }
  return out.sort((a, b) => b.mergedAt - a.mergedAt);
}

// Every merged PR by one author, newest first.
export function mergedByAuthor(history: HistoryFile, config: PrDeskConfig, login: string, repo: string | null = null): MonthPr[] {
  const l = login.toLowerCase();
  const g = classifyAuthor(login, config).group;
  const out: MonthPr[] = [];
  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const row of h.rows) if (row[2].toLowerCase() === l) out.push(toMonthPr(r, row, g));
  }
  return out.sort((a, b) => b.mergedAt - a.mergedAt);
}

export { median };

// ---- Issues and discussions ----
//
// Computed from the page's derived items (deriveIssues / deriveDiscussions),
// which already carry group, kind, outcome and business-day ages. Medians are
// business days. Months run continuously from the first to the last, so the
// opened and closed charts line up.

const sec = (iso: string) => Date.parse(iso) / 1000;

function periodStartSec(now: number, period: Period): number {
  const days = PERIODS.find((p) => p.key === period)?.days ?? null;
  return days == null ? -Infinity : (now - days * 86_400_000) / 1000;
}

function monthRange(keys: Iterable<string>): string[] {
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

const add = (r: Record<string, number>, k: string, n = 1) => (r[k] = (r[k] ?? 0) + n);
const medianOrNull = (xs: number[] | undefined) => (xs?.length ? median(xs) : null);

function bucketMedians(b: Record<string, number[]>) {
  return {
    median: Object.fromEntries(Object.entries(b).map(([k, xs]) => [k, medianOrNull(xs)])),
    n: Object.fromEntries(Object.entries(b).map(([k, xs]) => [k, xs.length])),
  };
}

export type IssueTrendStats = {
  opened: number;
  closed: number;
  closedDone: number;
  notPlanned: number;
  // Share of closes that were not planned or duplicates.
  notPlannedShare: number | null;
  openNow: number;
  // Bugs and improvements closed as done.
  medianCloseDays: number | null;
  closeN: number;
  // Feature requests added to the roadmap project.
  medianRoadmapDays: number | null;
  roadmapN: number;
};

export type IssueTrendMonth = {
  month: string;
  opened: Record<string, number>;
  closed: Record<string, number>;
  notPlanned: Record<string, number>;
  close: { median: Record<string, number | null>; n: Record<string, number> };
  roadmap: { median: Record<string, number | null>; n: Record<string, number> };
};

export type IssueTrends = { byGroup: Record<string, IssueTrendStats>; months: IssueTrendMonth[] };

export function computeIssueTrends(
  items: IssueItem[],
  config: PrDeskConfig,
  now: number,
  period: Period,
  kind: KindTab | "all",
): IssueTrends {
  const from = periodStartSec(now, period);
  const tz = config.businessDays.timezone;
  type Acc = { opened: number; closed: number; done: number; notPlanned: number; open: number; close: number[]; roadmap: number[] };
  const acc: Record<string, Acc> = {};
  const get = (k: string) => (acc[k] ??= { opened: 0, closed: 0, done: 0, notPlanned: 0, open: 0, close: [], roadmap: [] });
  for (const k of ["all", ...groupKeys(config)]) get(k);
  type M = { opened: Record<string, number>; closed: Record<string, number>; notPlanned: Record<string, number>; close: Record<string, number[]>; roadmap: Record<string, number[]> };
  const months = new Map<string, M>();
  const month = (s: number) => {
    const k = monthKey(s, tz);
    let m = months.get(k);
    if (!m) months.set(k, (m = { opened: {}, closed: {}, notPlanned: {}, close: {}, roadmap: {} }));
    return m;
  };

  for (const i of items) {
    if (kind !== "all" && i.tab !== kind) continue;
    const groups = ["all", i.group];
    if (i.open) for (const g of groups) get(g).open++;
    const created = sec(i.createdAt);
    if (created >= from) {
      const m = month(created);
      for (const g of groups) {
        get(g).opened++;
        add(m.opened, g);
      }
    }
    if (i.closedAt && sec(i.closedAt) >= from) {
      const closed = sec(i.closedAt);
      const m = month(closed);
      const done = i.outcome.key === "closed_done";
      const timed = done && (i.tab === "bug" || i.tab === "improvement");
      for (const g of groups) {
        const a = get(g);
        a.closed++;
        add(m.closed, g);
        if (done) a.done++;
        else {
          a.notPlanned++;
          add(m.notPlanned, g);
        }
        if (timed) {
          a.close.push(i.ageDays);
          (m.close[g] ??= []).push(i.ageDays);
        }
      }
    }
    if (i.tab === "feature" && i.roadmapAddedAt && sec(i.roadmapAddedAt) >= from) {
      const added = sec(i.roadmapAddedAt);
      const d = businessDaysBetween(created * 1000, added * 1000, config.businessDays);
      const m = month(added);
      for (const g of groups) {
        get(g).roadmap.push(d);
        (m.roadmap[g] ??= []).push(d);
      }
    }
  }

  const byGroup: Record<string, IssueTrendStats> = {};
  for (const [k, a] of Object.entries(acc)) {
    byGroup[k] = {
      opened: a.opened,
      closed: a.closed,
      closedDone: a.done,
      notPlanned: a.notPlanned,
      notPlannedShare: a.closed ? a.notPlanned / a.closed : null,
      openNow: a.open,
      medianCloseDays: medianOrNull(a.close),
      closeN: a.close.length,
      medianRoadmapDays: medianOrNull(a.roadmap),
      roadmapN: a.roadmap.length,
    };
  }
  const empty: M = { opened: {}, closed: {}, notPlanned: {}, close: {}, roadmap: {} };
  return {
    byGroup,
    months: monthRange(months.keys()).map((k) => {
      const m = months.get(k) ?? empty;
      return { month: k, opened: m.opened, closed: m.closed, notPlanned: m.notPlanned, close: bucketMedians(m.close), roadmap: bucketMedians(m.roadmap) };
    }),
  };
}

// Issues opened or closed in one month, newest first.
export function issuesInMonth(
  items: IssueItem[],
  config: PrDeskConfig,
  month: string,
  which: "opened" | "closed",
  group: string,
  kind: KindTab | "all",
): IssueItem[] {
  const tz = config.businessDays.timezone;
  const at = (i: IssueItem) => (which === "opened" ? i.createdAt : i.closedAt);
  return items
    .filter((i) => {
      const t = at(i);
      return (
        !!t &&
        (kind === "all" || i.tab === kind) &&
        (group === "all" || i.group === group) &&
        monthKey(sec(t), tz) === month
      );
    })
    .sort((a, b) => sec(at(b)!) - sec(at(a)!));
}

export type DiscussionTrendStats = {
  posted: number;
  withReply: number;
  medianFirstReplyDays: number | null;
  qa: number;
  qaAnswered: number;
  medianAnswerDays: number | null;
  ideas: number;
  ideasLinked: number;
  // Ideas whose linked issue was closed as done.
  ideasDone: number;
};

export type DiscussionTrendMonth = {
  month: string;
  posted: Record<string, number>;
  firstReply: { median: Record<string, number | null>; n: Record<string, number> };
};

export type DiscussionTrends = { byGroup: Record<string, DiscussionTrendStats>; months: DiscussionTrendMonth[] };

// Everything counts by the month a discussion was posted.
export function computeDiscussionTrends(
  items: DiscussionItem[],
  config: PrDeskConfig,
  now: number,
  period: Period,
  category: string | "all",
): DiscussionTrends {
  const from = periodStartSec(now, period);
  const tz = config.businessDays.timezone;
  const bd = (a: string, b: string) => businessDaysBetween(Date.parse(a), Date.parse(b), config.businessDays);
  type Acc = { posted: number; replied: number; first: number[]; qa: number; answered: number; answer: number[]; ideas: number; linked: number; done: number };
  const acc: Record<string, Acc> = {};
  const get = (k: string) => (acc[k] ??= { posted: 0, replied: 0, first: [], qa: 0, answered: 0, answer: [], ideas: 0, linked: 0, done: 0 });
  for (const k of ["all", ...groupKeys(config)]) get(k);
  const months = new Map<string, { posted: Record<string, number>; first: Record<string, number[]> }>();

  for (const d of items) {
    if (category !== "all" && d.category !== category) continue;
    const created = sec(d.createdAt);
    if (created < from) continue;
    const k = monthKey(created, tz);
    let m = months.get(k);
    if (!m) months.set(k, (m = { posted: {}, first: {} }));
    const first = d.firstReplyAt ? bd(d.createdAt, d.firstReplyAt) : null;
    for (const g of ["all", d.group]) {
      const a = get(g);
      a.posted++;
      add(m.posted, g);
      if (first != null) {
        a.replied++;
        a.first.push(first);
        (m.first[g] ??= []).push(first);
      }
      if (d.mode === "answer") {
        a.qa++;
        if (d.answerDays != null) {
          a.answered++;
          a.answer.push(d.answerDays);
        }
      }
      if (d.mode === "idea") {
        a.ideas++;
        if (d.outcome.key === "linked") {
          a.linked++;
          if (d.linked.some((i) => i.outcome.key === "closed_done")) a.done++;
        }
      }
    }
  }

  const byGroup: Record<string, DiscussionTrendStats> = {};
  for (const [k, a] of Object.entries(acc)) {
    byGroup[k] = {
      posted: a.posted,
      withReply: a.replied,
      medianFirstReplyDays: medianOrNull(a.first),
      qa: a.qa,
      qaAnswered: a.answered,
      medianAnswerDays: medianOrNull(a.answer),
      ideas: a.ideas,
      ideasLinked: a.linked,
      ideasDone: a.done,
    };
  }
  return {
    byGroup,
    months: monthRange(months.keys()).map((k) => {
      const m = months.get(k) ?? { posted: {}, first: {} };
      return { month: k, posted: m.posted, firstReply: bucketMedians(m.first) };
    }),
  };
}

export function discussionsInMonth(
  items: DiscussionItem[],
  config: PrDeskConfig,
  month: string,
  group: string,
  category: string | "all",
): DiscussionItem[] {
  const tz = config.businessDays.timezone;
  return items
    .filter(
      (d) =>
        (category === "all" || d.category === category) &&
        (group === "all" || d.group === group) &&
        monthKey(sec(d.createdAt), tz) === month,
    )
    .sort((a, b) => sec(b.createdAt) - sec(a.createdAt));
}
