// Builds overview.json (see overview-file.ts) from the synced data. Runs in
// the sync; pure, so the tests can run it too.

import { isBot } from "../core/bots";
import { monthKey } from "../core/calendar";
import type { DeskConfig } from "../core/config";
import { classifyAuthor, groupKeys } from "../core/groups";
import type { Outcome } from "../core/outcome";
import { OVERVIEW_MONTHS, OVERVIEW_VERSION, type OpenSummary, type OverviewFile, type OverviewScope } from "./overview-file";
import { subjectOn } from "../core/subjects";
import { computeTrends } from "./pulls/insights";
import type { HistoryFile } from "./pulls/files";
import { deriveIssues, issueTabs, type IssueItem } from "./issues/derive";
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

function summarize<T extends { open: boolean; outcome: Outcome }>(items: T[]): OpenSummary {
  const open = items.filter((i) => i.open);
  const m = new Map<string, { outcome: Outcome; n: number }>();
  for (const { outcome } of open) {
    if (outcome.tone !== "warn" && outcome.tone !== "danger") continue;
    const e = m.get(outcome.key);
    if (e) e.n++;
    else m.set(outcome.key, { outcome, n: 1 });
  }
  return { open: open.length, attention: [...m.values()] };
}

export function buildOverview(
  config: DeskConfig,
  nowMs: number,
  data: { history: HistoryFile | null; issueBoard: IssueBoard | null; issueHistory: IssueHistoryFile | null; discussionBoard: DiscussionBoard | null },
): OverviewFile {
  const tz = config.calendar.timezone;
  const months = lastMonths(nowMs, tz, OVERVIEW_MONTHS);
  const index = new Map(months.map((m, i) => [m, i]));
  const series = () => new Array<number>(months.length).fill(0);
  const bump = (arr: number[], sec: number) => {
    const i = index.get(monthKey(sec, tz));
    if (i != null) arr[i]++;
  };
  const sec = (iso: string) => Date.parse(iso) / 1000;

  const issues: IssueItem[] = config.issues && data.issueBoard ? deriveIssues(data.issueBoard, data.issueHistory, config, nowMs) : [];
  const byId = new Map(issues.map((i) => [i.id, i]));
  const discussions = config.discussions && data.discussionBoard
    ? deriveDiscussions(data.discussionBoard, config, config.issues ? byId : null, nowMs)
    : [];
  const tabs = config.issues ? issueTabs(config.issues) : [];
  const categories = Object.keys(config.discussions?.categories ?? {});
  const groups = ["all", ...groupKeys(config)];
  const repos = config.repos.length > 1 ? ["", ...config.repos] : [""];
  const inScope = (repo: string, group: string) => (x: { repo: string; group: string }) =>
    (!repo || x.repo === repo) && (group === "all" || x.group === group);

  const scopes: OverviewFile["scopes"] = {};
  for (const repo of repos) {
    scopes[repo] = {};
    const trends = subjectOn(config, "pulls") && data.history ? computeTrends(data.history, config, nowMs, "90d", repo || null) : null;
    for (const group of groups) {
      const scope: OverviewScope = {};
      if (trends && data.history) {
        const merged = series();
        for (const [r, h] of Object.entries(data.history.repos)) {
          if (repo && r !== repo) continue;
          for (const [, , author, , mergedAt] of h.rows) {
            if (isBot(author, config.bots)) continue;
            if (group !== "all" && classifyAuthor(author, config).group !== group) continue;
            bump(merged, mergedAt);
          }
        }
        scope.pulls = { recent: trends.byGroup[group], merged };
      }
      if (config.issues && data.issueBoard) {
        const mine = issues.filter(inScope(repo, group));
        const opened = series();
        const closed = series();
        for (const i of mine) {
          bump(opened, sec(i.createdAt));
          if (i.closedAt) bump(closed, sec(i.closedAt));
        }
        scope.issues = {
          tabs: Object.fromEntries(tabs.map((t) => [t.key, summarize(mine.filter((i) => i.tab === t.key))])),
          opened,
          closed,
        };
      }
      if (config.discussions && data.discussionBoard) {
        const mine = discussions.filter(inScope(repo, group));
        const posted = series();
        for (const d of mine) bump(posted, sec(d.createdAt));
        scope.discussions = {
          categories: Object.fromEntries(categories.map((c) => [c, summarize(mine.filter((d) => d.category === c))])),
          posted,
        };
      }
      scopes[repo][group] = scope;
    }
  }
  return { version: OVERVIEW_VERSION, generatedAt: new Date(nowMs).toISOString(), months, scopes };
}
