// Issue statistics for Trends, from the page's derived items (deriveIssues),
// which already carry group, kind, outcome and business-day ages. Medians are
// business days. Months run continuously from the first to the last, so the
// opened and closed charts line up.

import { businessDaysBetween, monthKey, monthRange } from "../../core/calendar";
import type { PrDeskConfig } from "../../core/config";
import { groupKeys } from "../../core/groups";
import { add, bucketMedians, medianOrNull, periodStartSec, sec, type Period } from "../../core/stats";
import type { IssueItem, KindTab } from "./derive";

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
