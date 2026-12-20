// Discussion outcome, per category mode (config `discussions.categories`).
// Pure, like issues.ts, and outcome-based like issues: no turn, no target.
//   answer  Q&A: answered, or not
//   idea    has a comment or reply linked an issue (then that issue's outcome)
//   list    has anyone but the author replied

import { isBot } from "../../core/bots";
import { businessDaysBetween } from "../../core/calendar";
import type { DiscussionMode, PrDeskConfig } from "../../core/config";
import { classifyAuthor, type GroupSource } from "../../core/groups";
import type { Outcome } from "../../core/outcome";
import type { IssueItem } from "../issues/derive";
import type { DiscussionBoard } from "./files";

export type DiscussionItem = {
  id: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  group: string;
  groupSource: GroupSource;
  category: string;
  mode: DiscussionMode;
  outcome: Outcome;
  open: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  reason: string | null;
  // Business days: open → now, closed → when it closed.
  ageDays: number;
  // Replies by anyone but the author and bots.
  replyCount: number;
  repliers: string[];
  firstReplyAt: string | null;
  lastReplyAt: string | null;
  answeredAt: string | null;
  answeredBy: string | null;
  // Business days from posting to the accepted answer.
  answerDays: number | null;
  upvotes: number;
  // Issues a comment or reply links (known issues only, when issues are tracked).
  linked: IssueItem[];
  // Referenced numbers that aren't known issues (PRs, discussions, or — when
  // issues aren't tracked — unverified).
  otherRefs: number[];
};

export const OUTCOME_ORDER: Record<DiscussionMode, string[]> = {
  answer: ["no_replies", "unanswered", "answered", "closed"],
  idea: ["no_issue", "linked", "closed"],
  list: ["no_replies", "replied", "closed"],
};

const REASONS: Record<string, string> = { RESOLVED: "Resolved", OUTDATED: "Outdated", DUPLICATE: "Duplicate" };

export function deriveDiscussions(
  board: DiscussionBoard | null,
  config: PrDeskConfig,
  // Issues by id ("owner/name#n"); null when issues aren't tracked.
  issues: Map<string, IssueItem> | null,
  now: number,
): DiscussionItem[] {
  const cats = config.discussions?.categories;
  if (!board || !cats) return [];
  const out: DiscussionItem[] = [];
  for (const d of board.discussions) {
    const mode = cats[d.category];
    if (!mode) continue;
    const authorL = d.author.toLowerCase();
    const others = d.replies.filter((r) => r.author.toLowerCase() !== authorL && !isBot(r.author, config.bots));
    const linked: IssueItem[] = [];
    const otherRefs: number[] = [];
    for (const n of d.refs) {
      const issue = issues?.get(`${d.repo}#${n}`);
      if (issue) linked.push(issue);
      else otherRefs.push(n);
    }
    // Without issue data a reference can't be checked; count it, unverified.
    const hasLink = issues ? linked.length > 0 : otherRefs.length > 0;
    const closed = d.closed;
    let outcome: Outcome;
    if (mode === "answer") {
      outcome = d.answeredAt
        ? { key: "answered", label: "Answered", tone: "ok", open: !closed }
        : closed
          ? { key: "closed", label: "Closed", tone: "neutral", open: false }
          : others.length === 0
            ? { key: "no_replies", label: "No replies", tone: "warn", open: true }
            : { key: "unanswered", label: "Replied, not answered", tone: "neutral", open: true };
    } else if (mode === "idea") {
      outcome = hasLink
        ? { key: "linked", label: "Linked to an issue", tone: "ok", open: !closed }
        : closed
          ? { key: "closed", label: "Closed", tone: "neutral", open: false }
          : { key: "no_issue", label: "No issue yet", tone: "warn", open: true };
    } else {
      outcome = closed
        ? { key: "closed", label: "Closed", tone: "neutral", open: false }
        : others.length === 0
          ? { key: "no_replies", label: "No replies", tone: "warn", open: true }
          : { key: "replied", label: "Replied", tone: "neutral", open: true };
    }
    const { group, source } = classifyAuthor(d.author, config);
    const end = closed && d.closedAt ? Date.parse(d.closedAt) : now;
    out.push({
      id: `${d.repo}#${d.number}`,
      repo: d.repo,
      number: d.number,
      title: d.title,
      url: d.url,
      author: d.author,
      group,
      groupSource: source,
      category: d.category,
      mode,
      outcome,
      open: !closed,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      closedAt: d.closedAt,
      reason: d.stateReason ? REASONS[d.stateReason] ?? d.stateReason.toLowerCase() : null,
      ageDays: businessDaysBetween(Date.parse(d.createdAt), end, config.businessDays),
      replyCount: others.length,
      repliers: Array.from(new Set(others.map((r) => r.author))),
      firstReplyAt: others[0]?.at ?? null,
      lastReplyAt: others.at(-1)?.at ?? null,
      answeredAt: d.answeredAt,
      answeredBy: d.answeredBy,
      answerDays: d.answeredAt ? businessDaysBetween(Date.parse(d.createdAt), Date.parse(d.answeredAt), config.businessDays) : null,
      upvotes: d.upvotes,
      linked,
      otherRefs,
    });
  }
  return out;
}
