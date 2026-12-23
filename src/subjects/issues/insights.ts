// Issue figures for Insights, from the derived items (deriveIssues), which
// already carry group, type, outcome and business-day ages.

import { businessDaysBetween } from "../../core/calendar";
import { daysText, num, plural, shortDays } from "../../core/format";
import { FEW, cell, chartMax, figure, inColumn, periodText, unitOf, type Insight, type InsightInput } from "../../core/insight";
import { within, type Span } from "../../core/periods";
import { median } from "../../core/stats";
import { issueTabs, roadmapProject, type IssueItem } from "./derive";
import type { DeskConfig } from "../../core/config";

export type IssueStats = {
  opened: number;
  closed: number;
  done: number; // closed as done, not as not planned or a duplicate
  medianCloseDays: number | null; // of those closed as done
  medianRoadmapDays: number | null; // opened → added to the roadmap, for those added
};

const ms = (iso: string) => Date.parse(iso);

export function issueStats(items: IssueItem[], span: Span, config: DeskConfig): IssueStats {
  const test = within(span);
  const closed = items.filter((i) => i.closedAt && test(ms(i.closedAt)));
  const done = closed.filter((i) => i.outcome.key === "closed_done");
  const added = items.filter((i) => i.mode === "roadmap" && i.roadmapAddedAt && test(ms(i.roadmapAddedAt)));
  return {
    opened: items.filter((i) => test(ms(i.createdAt))).length,
    closed: closed.length,
    done: done.length,
    medianCloseDays: median(done.map((i) => i.ageDays)),
    medianRoadmapDays: median(added.map((i) => businessDaysBetween(ms(i.createdAt), ms(i.roadmapAddedAt!), config.calendar))),
  };
}

// Closed for every 100 opened.
const rate = (s: IssueStats | null) => (s && s.opened >= FEW ? Math.round((s.closed / s.opened) * 100) : null);
const net = (s: IssueStats) => s.opened - s.closed;
const signed = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : "0");

function headline(now: IssueStats, prev: IssueStats | null): string {
  if (!now.opened && !now.closed) return "No issues were opened or closed in this period";
  const r = rate(now);
  if (r == null) return `${plural(now.opened, "issue")} opened and ${num(now.closed)} closed in this period`;
  const before = rate(prev);
  return `We closed ${num(r)} issues for every 100 opened${before == null ? "" : r === before ? ", the same as before" : `, ${r < before ? "down" : "up"} from ${num(before)}`}`;
}

export function issueInsight(all: IssueItem[], { config, view, group, column }: InsightInput): Insight {
  const inGroup = (g: string) => (g === "all" ? all : all.filter((i) => i.group === g));
  const both = (g: string) => {
    const xs = inGroup(g);
    return { now: issueStats(xs, view.now, config), prev: view.prev && issueStats(xs, view.prev, config) };
  };
  const mine = inGroup(group);
  const { now, prev } = both(group);
  const unit = unitOf(view);
  const cols = view.columns.map((c) => issueStats(mine, c, config));

  const unclassified = (i: IssueItem) => i.kind === "unclassified";
  const types = [
    ...issueTabs(config.issues!).map((t) => ({ label: t.label, items: mine.filter((i) => i.tab === t.key && !unclassified(i)) })),
    { label: "No type", items: mine.filter(unclassified) },
  ]
    .map((t) => ({ label: t.label, s: issueStats(t.items, view.now, config) }))
    .filter((t) => t.s.opened || t.s.closed);
  const widest = Math.max(1, ...types.flatMap((t) => [t.s.opened, t.s.closed]));

  const inCol = within(view.columns[column]);
  const at = cols[column];
  const backlog = figure("Backlog change", net(now), prev && net(prev), signed, "down");

  return {
    headline: headline(now, prev),
    figures: [
      figure("Opened", now.opened, prev?.opened, num, "flat"),
      figure("Closed", now.closed, prev?.closed, num, "flat"),
      { ...backlog, note: backlog.note.replace(/^(up|down) from/, "was") },
      figure("Typical time to close", now.medianCloseDays, prev?.medianCloseDays, daysText, "down"),
      ...(roadmapProject(config.issues!) ? [figure("Typical time to roadmap", now.medianRoadmapDays, prev?.medianRoadmapDays, daysText, "down")] : []),
    ],
    charts: [
      {
        title: "Opened and closed",
        line: `Issues each ${unit}. The first bar is opened, the green one closed.`,
        max: Math.max(1, ...cols.flatMap((c) => [c.opened, c.closed])),
        columns: cols.map((c) => ({ values: [c.opened, c.closed], text: c.opened ? num(c.opened) : "", alt: `${num(c.opened)} opened, ${num(c.closed)} closed`, few: false })),
      },
      {
        title: "Typical time to close",
        line: `Median business days, for issues closed as done that ${unit}`,
        max: chartMax(cols.map((c) => c.medianCloseDays)),
        columns: cols.map((c) => ({
          values: [c.medianCloseDays],
          text: c.medianCloseDays == null ? "" : shortDays(c.medianCloseDays),
          alt: c.medianCloseDays == null ? "none closed as done" : `${daysText(c.medianCloseDays)}, from ${plural(c.done, "issue")}`,
          few: c.done < FEW,
        })),
      },
    ],
    split: {
      title: "Which types are building up",
      line: `Blue is opened, green is closed, ${periodText(view)}`,
      rows: types.map((t) => ({
        label: t.label,
        bars: [
          { share: t.s.opened / widest, text: `${num(t.s.opened)} opened`, kind: "main" as const },
          { share: t.s.closed / widest, text: `${num(t.s.closed)} closed`, kind: "second" as const },
        ],
      })),
    },
    list: {
      title: inColumn("Took longest to close", view, column),
      line: `${num(at.opened)} opened and ${num(at.closed)} closed.`,
      empty: `Nothing was closed as done this ${unit}.`,
      items: mine
        .filter((i) => i.outcome.key === "closed_done" && inCol(ms(i.closedAt!)))
        .sort((a, b) => b.ageDays - a.ageDays)
        .map((i) => ({ kind: "issue" as const, id: i.id, number: i.number, title: i.title, author: i.author, note: daysText(i.ageDays) })),
    },
    table: {
      head: ["Opened", "Closed", "Backlog change", "Time to close"],
      row: (g) => {
        const s = both(g);
        return [
          cell(s.now.opened, s.prev?.opened, num),
          cell(s.now.closed, s.prev?.closed, num),
          cell(net(s.now), s.prev && net(s.prev), signed),
          cell(s.now.medianCloseDays, s.prev?.medianCloseDays, daysText),
        ];
      },
    },
    few: `In the time to close chart, faded ${unit}s have fewer than ${FEW} closed issues.`,
    foot: "Times are in business days. Time to close counts issues closed as done. Issues have no response target.",
  };
}
