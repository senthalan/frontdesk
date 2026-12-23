// Merged-PR figures over the full history (history.json). Groups use today's
// config, so a re-grouped author moves in the past too.

import { isBot } from "../../core/bots";
import { businessDaysBetween } from "../../core/calendar";
import type { DeskConfig } from "../../core/config";
import { durationText, num, pct, pctText, plural, shortHours } from "../../core/format";
import { classifyAuthor } from "../../core/groups";
import { FEW, cell, chartMax, figure, inColumn, periodText, unitOf, type Insight, type InsightInput } from "../../core/insight";
import { within, type Span } from "../../core/periods";
import { median } from "../../core/stats";
import { targetsOf } from "./derive";
import type { HistoryFile, HistoryRow } from "./files";

export type MergedPr = {
  id: string; // "owner/name#n"
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  group: string;
  createdAt: number; // Unix seconds
  mergedAt: number;
  mergedBy: string | null;
  // The first review or comment by someone other than the author, null when
  // there was none.
  firstResponseH: number | null;
  firstResponseDays: number | null; // the same in business days
  timeToMergeH: number;
};

function toMerged(repo: string, row: HistoryRow, group: string, config: DeskConfig): MergedPr {
  const [number, title, author, created, mergedAt, mergedBy, firstAt] = row;
  return {
    id: `${repo}#${number}`,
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
    firstResponseDays: firstAt != null ? businessDaysBetween(created * 1000, firstAt * 1000, config.calendar) : null,
    timeToMergeH: Math.max(0, mergedAt - created) / 3600,
  };
}

// Every merged PR, bots left out.
export function mergedPrs(history: HistoryFile, config: DeskConfig, repo: string | null = null): MergedPr[] {
  const groupOf = new Map<string, string>();
  const group = (author: string) => {
    let g = groupOf.get(author);
    if (!g) groupOf.set(author, (g = classifyAuthor(author, config).group));
    return g;
  };
  const out: MergedPr[] = [];
  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const row of h.rows) if (!isBot(row[2], config.bots)) out.push(toMerged(r, row, group(row[2]), config));
  }
  return out;
}

// Every merged PR by one author, newest first.
export function mergedByAuthor(history: HistoryFile, config: DeskConfig, login: string, repo: string | null = null): MergedPr[] {
  const l = login.toLowerCase();
  const g = classifyAuthor(login, config).group;
  const out: MergedPr[] = [];
  for (const [r, h] of Object.entries(history.repos)) {
    if (repo && r !== repo) continue;
    for (const row of h.rows) if (row[2].toLowerCase() === l) out.push(toMerged(r, row, g, config));
  }
  return out.sort((a, b) => b.mergedAt - a.mergedAt);
}

// One merged PR by id, for a link to a PR that has since merged.
export function findMerged(history: HistoryFile, config: DeskConfig, id: string): MergedPr | null {
  const [repo, number] = id.split("#");
  const row = history.repos[repo]?.rows.find((r) => r[0] === Number(number));
  return row && !isBot(row[2], config.bots) ? toMerged(repo, row, classifyAuthor(row[2], config).group, config) : null;
}

export type GroupStats = {
  merged: number;
  responded: number;
  medianFirstResponseH: number | null;
  medianTimeToMergeH: number | null;
  // Share of merged PRs whose first response came within the first-review
  // target (business days). One merged with no response isn't on time.
  withinTarget: number | null;
};

export function prStats(prs: MergedPr[], config: DeskConfig): GroupStats {
  const target = targetsOf(config).firstReview;
  const answered = prs.filter((p) => p.firstResponseH != null);
  return {
    merged: prs.length,
    responded: answered.length,
    medianFirstResponseH: median(answered.map((p) => p.firstResponseH!)),
    medianTimeToMergeH: median(prs.map((p) => p.timeToMergeH)),
    withinTarget: prs.length ? answered.filter((p) => p.firstResponseDays! <= target).length / prs.length : null,
  };
}

// How long the first response took, in steps built from the target (2 days:
// within 1, 1 to 2, 2 to 5, over 5), then those that never got one.
export function responseSteps(config: DeskConfig): { label: string; test: (p: MergedPr) => boolean }[] {
  const target = targetsOf(config).firstReview;
  const edges = [...new Set([1, target, target + 3])].sort((a, b) => a - b);
  const d = (p: MergedPr) => p.firstResponseDays;
  return [
    ...edges.map((to, i) => {
      const from = i ? edges[i - 1] : null;
      return {
        label: from == null ? (to === 1 ? "Within a day" : `Within ${plural(to, "day")}`) : `${from} to ${plural(to, "day")}`,
        test: (p: MergedPr) => d(p) != null && d(p)! <= to && (from == null || d(p)! > from),
      };
    }),
    { label: `Over ${plural(edges[edges.length - 1], "day")}`, test: (p) => d(p) != null && d(p)! > edges[edges.length - 1] },
    { label: "No response", test: (p) => d(p) == null },
  ];
}

// Points of on-time share that count as a change (like the Overview's verdict).
const MOVED = 5;

function headline(now: GroupStats, prev: GroupStats | null): string {
  if (!now.merged) return "No pull requests were merged in this period";
  if (now.merged < FEW) return `Only ${plural(now.merged, "PR")} ${now.merged === 1 ? "was" : "were"} merged in this period`;
  if (!prev || prev.merged < FEW) return `${pctText(now.withinTarget)} of first responses came on time`;
  const d = pct(now.withinTarget!) - pct(prev.withinTarget!);
  return `First responses to PRs are ${d <= -MOVED ? "getting slower" : d >= MOVED ? "getting faster" : "holding steady"}`;
}

export function pullInsight(all: MergedPr[], { config, view, group, column }: InsightInput): Insight {
  const inGroup = (g: string) => (g === "all" ? all : all.filter((p) => p.group === g));
  const inSpan = (xs: MergedPr[], s: Span) => {
    const test = within(s);
    return xs.filter((p) => test(p.mergedAt * 1000));
  };
  const both = (g: string) => {
    const xs = inGroup(g);
    return { now: prStats(inSpan(xs, view.now), config), prev: view.prev && prStats(inSpan(xs, view.prev), config) };
  };
  const mine = inGroup(group);
  const { now, prev } = both(group);
  const unit = unitOf(view);
  const target = targetsOf(config).firstReview;

  const cols = view.columns.map((c) => prStats(inSpan(mine, c), config));
  const nowPrs = inSpan(mine, view.now);
  const prevPrs = view.prev ? inSpan(mine, view.prev) : [];
  const steps = responseSteps(config).map((s) => ({
    label: s.label,
    now: nowPrs.length ? nowPrs.filter(s.test).length / nowPrs.length : 0,
    prev: prevPrs.length ? prevPrs.filter(s.test).length / prevPrs.length : null,
  }));
  const widest = Math.max(1e-9, ...steps.flatMap((s) => [s.now, s.prev ?? 0]));
  const picked = inSpan(mine, view.columns[column]);
  const at = cols[column];

  return {
    headline: headline(now, prev),
    figures: [
      figure("First responses on time", now.withinTarget, prev?.withinTarget, (x) => pctText(x), "up"),
      figure("Typical first response", now.medianFirstResponseH, prev?.medianFirstResponseH, durationText, "down"),
      figure("Typical time to merge", now.medianTimeToMergeH, prev?.medianTimeToMergeH, durationText, "down"),
      figure("PRs merged", now.merged, prev?.merged, num, "flat"),
    ],
    charts: [
      {
        title: "First responses on time",
        line: `Share of PRs merged each ${unit} answered within ${plural(target, "business day")}`,
        max: 1,
        columns: cols.map((c) => ({
          values: [c.withinTarget],
          text: c.merged ? pctText(c.withinTarget) : "",
          alt: c.merged ? `${pctText(c.withinTarget)} of ${plural(c.merged, "PR")} on time` : "nothing merged",
          few: c.merged < FEW,
        })),
      },
      {
        title: "Typical first response",
        line: "Median time from opening to the first review or comment",
        max: chartMax(cols.map((c) => c.medianFirstResponseH)),
        columns: cols.map((c) => ({
          values: [c.medianFirstResponseH],
          text: c.medianFirstResponseH == null ? "" : shortHours(c.medianFirstResponseH),
          alt: c.medianFirstResponseH == null ? "no responses" : `${durationText(c.medianFirstResponseH)}, from ${plural(c.responded, "PR")}`,
          few: c.responded < FEW,
        })),
      },
    ],
    split: {
      title: "How long the first response took",
      line: prevPrs.length ? `Share of merged PRs. Blue is the ${periodText(view)}, grey is ${view.before}.` : `Share of merged PRs, ${periodText(view)}`,
      rows: steps.map((s) => ({
        label: s.label,
        bars: [
          { share: s.now / widest, text: pctText(s.now), kind: "main" as const },
          ...(s.prev == null ? [] : [{ share: s.prev / widest, text: pctText(s.prev), kind: "before" as const }]),
        ],
      })),
    },
    list: {
      title: inColumn("Slowest first responses", view, column),
      line: at.merged ? `${num(at.merged)} merged, ${pctText(at.withinTarget)} answered on time.` : "",
      empty: at.merged ? "None of them got a response before merging." : `Nothing was merged this ${unit}.`,
      items: picked
        .filter((p) => p.firstResponseH != null)
        .sort((a, b) => b.firstResponseH! - a.firstResponseH!)
        .map((p) => ({ kind: "pr" as const, id: p.id, number: p.number, title: p.title, author: p.author, note: durationText(p.firstResponseH) })),
    },
    table: {
      head: ["On time", "Typical first response", "Time to merge", "Merged"],
      row: (g) => {
        const s = both(g);
        return [
          cell(s.now.withinTarget, s.prev?.withinTarget, (x) => pctText(x)),
          cell(s.now.medianFirstResponseH, s.prev?.medianFirstResponseH, durationText),
          cell(s.now.medianTimeToMergeH, s.prev?.medianTimeToMergeH, durationText),
          cell(s.now.merged, s.prev?.merged, num),
        ];
      },
    },
    few: `Faded ${unit}s have fewer than ${FEW} merged PRs.`,
    foot: `Each PR counts in the ${unit} it was merged. On time and the breakdown use business days; typical times are plain elapsed time. “No response” means it was merged without a review or comment from anyone but its author and bots, and it counts as not on time.`,
  };
}
