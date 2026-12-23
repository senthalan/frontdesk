// Discussion figures for Insights, from the derived items
// (deriveDiscussions). Everything counts in the week or month a discussion
// was posted.

import { businessDaysBetween } from "../../core/calendar";
import type { DeskConfig } from "../../core/config";
import { daysText, num, pctText, plural, shortDays } from "../../core/format";
import { FEW, cell, chartMax, figure, inColumn, periodText, unitOf, type Insight, type InsightInput } from "../../core/insight";
import { within, type Span } from "../../core/periods";
import { median } from "../../core/stats";
import type { DiscussionItem } from "./derive";

export type DiscussionStats = {
  posted: number;
  replied: number;
  medianReplyDays: number | null;
  questions: number;
  answered: number;
  ideas: number;
  linked: number;
};

export function discussionStats(items: DiscussionItem[], span: Span, config: DeskConfig): DiscussionStats {
  const test = within(span);
  const posted = items.filter((d) => test(Date.parse(d.createdAt)));
  const replied = posted.filter((d) => d.firstReplyAt);
  const questions = posted.filter((d) => d.mode === "answer");
  const ideas = posted.filter((d) => d.mode === "idea");
  return {
    posted: posted.length,
    replied: replied.length,
    medianReplyDays: median(replied.map((d) => businessDaysBetween(Date.parse(d.createdAt), Date.parse(d.firstReplyAt!), config.calendar))),
    questions: questions.length,
    answered: questions.filter((d) => d.answeredAt).length,
    ideas: ideas.length,
    linked: ideas.filter((d) => d.outcome.key === "linked").length,
  };
}

const share = (s: DiscussionStats | null) => (s && s.posted ? s.replied / s.posted : null);
const of = (n: number, total: number) => (total ? `${num(n)} of ${num(total)}` : "–");

function headline(now: DiscussionStats, prev: DiscussionStats | null): string {
  if (!now.posted) return "No discussions were posted in this period";
  if (now.posted < FEW) return `Only ${plural(now.posted, "discussion")} ${now.posted === 1 ? "was" : "were"} posted in this period`;
  const text = pctText(share(now));
  const before = prev && prev.posted >= FEW ? pctText(share(prev)) : null;
  const change = before == null ? "" : before === text ? ", the same as before" : `, ${share(now)! < share(prev)! ? "down" : "up"} from ${before}`;
  return `${text} of new discussions got a reply${change}`;
}

export function discussionInsight(all: DiscussionItem[], { config, view, group, column }: InsightInput): Insight {
  const inGroup = (g: string) => (g === "all" ? all : all.filter((d) => d.group === g));
  const both = (g: string) => {
    const xs = inGroup(g);
    return { now: discussionStats(xs, view.now, config), prev: view.prev && discussionStats(xs, view.prev, config) };
  };
  const mine = inGroup(group);
  const { now, prev } = both(group);
  const unit = unitOf(view);
  const cols = view.columns.map((c) => discussionStats(mine, c, config));
  const cats = Object.entries(config.discussions!.categories);
  const byCategory = cats
    .map(([c]) => ({ label: c, s: discussionStats(mine.filter((d) => d.category === c), view.now, config) }))
    .filter((c) => c.s.posted);
  const widest = Math.max(1, ...byCategory.map((c) => c.s.posted));
  const hasIdeas = cats.some(([, m]) => m === "idea");
  const ratio = (label: string, n: number, total: number, pn?: number, ptotal?: number) => ({
    label,
    value: of(n, total),
    note: ptotal ? `was ${of(pn!, ptotal)}` : "",
    tone: "flat" as const,
  });
  const inCol = within(view.columns[column]);
  const at = cols[column];

  return {
    headline: headline(now, prev),
    figures: [
      figure("Got a reply", share(now), share(prev), (x) => pctText(x), "up"),
      figure("Typical first reply", now.medianReplyDays, prev?.medianReplyDays, daysText, "down"),
      figure("Posted", now.posted, prev?.posted, num, "flat"),
      ...(hasIdeas ? [ratio("Ideas linked to an issue", now.linked, now.ideas, prev?.linked, prev?.ideas)] : []),
      ...(now.questions ? [ratio("Questions answered", now.answered, now.questions, prev?.answered, prev?.questions)] : []),
    ],
    charts: [
      {
        title: "Posted and replied to",
        line: `Discussions each ${unit}. The first bar is posted, the green one got a reply.`,
        max: Math.max(1, ...cols.map((c) => c.posted)),
        columns: cols.map((c) => ({ values: [c.posted, c.replied], text: c.posted ? num(c.posted) : "", alt: `${num(c.posted)} posted, ${num(c.replied)} got a reply`, few: false })),
      },
      {
        title: "Typical first reply",
        line: "Median business days, for those that got a reply",
        max: chartMax(cols.map((c) => c.medianReplyDays)),
        columns: cols.map((c) => ({
          values: [c.medianReplyDays],
          text: c.medianReplyDays == null ? "" : shortDays(c.medianReplyDays),
          alt: c.medianReplyDays == null ? "no replies" : `${daysText(c.medianReplyDays)}, from ${plural(c.replied, "discussion")}`,
          few: c.replied < FEW,
        })),
      },
    ],
    split: {
      title: "By category",
      line: `Blue is posted, green got a reply, ${periodText(view)}`,
      rows: byCategory.map((c) => ({
        label: c.label,
        bars: [
          { share: c.s.posted / widest, text: `${num(c.s.posted)} posted`, kind: "main" as const },
          { share: c.s.replied / widest, text: `${num(c.s.replied)} replied`, kind: "second" as const },
        ],
      })),
    },
    list: {
      title: view.weekly ? `Still no reply, posted ${view.columns[column].name}` : inColumn("Still no reply, posted", view, column),
      line: `${num(at.posted)} posted, ${num(at.replied)} got a reply.`,
      empty: at.posted ? "Every one got a reply." : `Nothing was posted this ${unit}.`,
      items: mine
        .filter((d) => !d.firstReplyAt && inCol(Date.parse(d.createdAt)))
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        .map((d) => ({ kind: "discussion" as const, id: d.id, number: d.number, title: d.title, author: d.author, note: d.open ? d.category : `${d.category}, closed` })),
    },
    table: {
      head: ["Got a reply", "Typical first reply", "Posted", ...(hasIdeas ? ["Ideas linked"] : [])],
      row: (g) => {
        const s = both(g);
        return [
          cell(share(s.now), share(s.prev), (x) => pctText(x)),
          cell(s.now.medianReplyDays, s.prev?.medianReplyDays, daysText),
          cell(s.now.posted, s.prev?.posted, num),
          ...(hasIdeas ? [{ value: of(s.now.linked, s.now.ideas), was: s.prev?.ideas ? `was ${of(s.prev.linked, s.prev.ideas)}` : "" }] : []),
        ];
      },
    },
    few: `In the first reply chart, faded ${unit}s have fewer than ${FEW} replies.`,
    foot: `Everything counts in the ${unit} it was posted, in business days. A reply is from anyone but the author and bots.`,
  };
}
