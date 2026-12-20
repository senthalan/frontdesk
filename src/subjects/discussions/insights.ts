// Discussion statistics for Trends, from the derived items
// (deriveDiscussions). Everything counts by the month a discussion was posted.

import { businessDaysBetween, monthKey, monthRange } from "../../core/calendar";
import type { PrDeskConfig } from "../../core/config";
import { groupKeys } from "../../core/groups";
import { add, bucketMedians, medianOrNull, periodStartSec, sec, type Period } from "../../core/stats";
import type { DiscussionItem } from "./derive";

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
