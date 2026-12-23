// Builds overview.json (see overview-file.ts) from the synced data. Runs in
// the sync; pure, so the tests can run it too.

import { monthKey } from "../core/calendar";
import type { DeskConfig } from "../core/config";
import { groupKeys } from "../core/groups";
import { OVERVIEW_MONTHS, OVERVIEW_PERIODS, OVERVIEW_VERSION, PERIOD_DAYS, type OverviewFile, type OverviewScope } from "./overview-file";
import { subjectOn } from "../core/subjects";
import { computeTrends } from "./pulls/insights";
import type { HistoryFile } from "./pulls/files";
import { deriveIssues, type IssueItem } from "./issues/derive";
import { sortReason, type SortReason } from "./issues/sorting";
import type { IssueBoard, IssueHistoryFile } from "./issues/files";
import { deriveDiscussions } from "./discussions/derive";
import type { DiscussionBoard } from "./discussions/files";

function lastMonths(nowMs: number, timeZone: string, n: number): string[] {
  let [y, m] = monthKey(nowMs / 1000, timeZone).split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, "0")}`);
    if (--m === 0) {
      m = 12;
      y--;
    }
  }
  return out;
}

// When a calendar month ends: the first instant whose month is later. Found by
// stepping back from a safe upper bound, so time zones need no special case.
function monthEnd(month: string, timeZone: string): number {
  const [y, m] = month.split("-").map(Number);
  const HOUR = 3_600_000;
  let t = Date.UTC(y, m, 1) + 24 * HOUR;
  while (monthKey((t - HOUR) / 1000, timeZone) > month) t -= HOUR;
  return t;
}

const FOLLOW_UP = new Set(["no_replies", "unanswered", "no_issue"]);

export function buildOverview(
  config: DeskConfig,
  nowMs: number,
  data: { history: HistoryFile | null; issueBoard: IssueBoard | null; issueHistory: IssueHistoryFile | null; discussionBoard: DiscussionBoard | null },
): OverviewFile {
  const tz = config.calendar.timezone;
  const months = lastMonths(nowMs, tz, OVERVIEW_MONTHS);
  const ends = months.map((m) => Math.min(monthEnd(m, tz), nowMs));
  const PERIOD = PERIOD_DAYS * 86_400_000;
  const periods = Array.from({ length: OVERVIEW_PERIODS }, (_, i) => {
    const to = nowMs - (OVERVIEW_PERIODS - 1 - i) * PERIOD;
    return { from: to - PERIOD, to };
  });
  const ms = (iso: string) => Date.parse(iso);

  const issues: IssueItem[] = config.issues && data.issueBoard ? deriveIssues(data.issueBoard, data.issueHistory, config, nowMs) : [];
  const byId = new Map(issues.map((i) => [i.id, i]));
  const discussions = config.discussions && data.discussionBoard
    ? deriveDiscussions(data.discussionBoard, config, config.issues ? byId : null, nowMs)
    : [];
  const groups = ["all", ...groupKeys(config)];
  const repos = config.repos.length > 1 ? ["", ...config.repos] : [""];
  const inScope = (repo: string, group: string) => (x: { repo: string; group: string }) =>
    (!repo || x.repo === repo) && (group === "all" || x.group === group);

  const scopes: OverviewFile["scopes"] = {};
  for (const repo of repos) {
    scopes[repo] = {};
    const { history, issueBoard } = data;
    const trends = subjectOn(config, "pulls") && history ? periods.map((p) => computeTrends(history, config, p.to, "90d", repo || null)) : null;
    for (const group of groups) {
      const scope: OverviewScope = {};
      if (trends) {
        const stats = trends.map((t) => t.byGroup[group]);
        scope.pulls = { recent: stats[stats.length - 1], before: stats[stats.length - 2], onTime: stats.map((s) => s.withinTarget) };
      }
      if (config.issues && issueBoard) {
        const mine = issues.filter(inScope(repo, group));
        const since = nowMs - PERIOD;
        const toSort: Record<SortReason, number> = { type: 0, triage: 0, roadmap: 0, rejected: 0 };
        for (const i of mine) {
          const r = sortReason(i, issueBoard, config);
          if (r) toSort[r]++;
        }
        const openAt = (t: number) => mine.filter((i) => ms(i.createdAt) <= t && (!i.closedAt || ms(i.closedAt) > t)).length;
        scope.issues = {
          open: mine.filter((i) => i.open).length,
          toSort,
          opened: mine.filter((i) => ms(i.createdAt) >= since).length,
          closed: mine.filter((i) => i.closedAt && ms(i.closedAt) >= since).length,
          openByMonth: ends.map(openAt),
        };
      }
      if (config.discussions && data.discussionBoard) {
        const open = discussions.filter(inScope(repo, group)).filter((d) => d.open);
        scope.discussions = { open: open.length, followUp: open.filter((d) => FOLLOW_UP.has(d.outcome.key)).length };
      }
      scopes[repo][group] = scope;
    }
  }
  return { version: OVERVIEW_VERSION, generatedAt: new Date(nowMs).toISOString(), months, periods: periods.map((p) => ({ from: new Date(p.from).toISOString(), to: new Date(p.to).toISOString() })), scopes };
}
