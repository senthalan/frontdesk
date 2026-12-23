// Which discussions need a follow-up, and what a row says about each. Pure;
// the sync counts with the same rule for the Overview.
//
// It groups outcomes that wait for someone: no reply, a question with no
// accepted answer, an idea no issue came out of. Like "needs sorting" for
// issues, it isn't a turn or a target.

import { businessDaysBetween } from "../../core/calendar";
import type { DeskConfig } from "../../core/config";
import type { DiscussionItem } from "./derive";

const FOLLOW_UP = new Set(["no_replies", "unanswered", "no_issue"]);
export const needsFollowUp = (d: DiscussionItem) => d.open && FOLLOW_UP.has(d.outcome.key);

export type DiscussionFilter = "open" | "followup" | "silent" | "answer" | "issue" | "ok" | "closed";

export const DISCUSSION_FILTERS: { key: DiscussionFilter; label: string }[] = [
  { key: "open", label: "All open" },
  { key: "followup", label: "Needs a follow-up" },
  { key: "silent", label: "No replies" },
  { key: "answer", label: "Not answered" },
  { key: "issue", label: "No issue yet" },
  { key: "ok", label: "Followed up" },
  { key: "closed", label: "Recently closed" },
];

export const RECENT_DAYS = 90;

export function filterDiscussions(items: DiscussionItem[], f: DiscussionFilter, now: number): DiscussionItem[] {
  switch (f) {
    case "open":
      return items.filter((d) => d.open);
    case "followup":
      return items.filter(needsFollowUp);
    case "silent":
      return items.filter((d) => needsFollowUp(d) && d.replyCount === 0);
    case "answer":
      return items.filter((d) => d.open && d.mode === "answer" && needsFollowUp(d));
    case "issue":
      return items.filter((d) => d.open && d.outcome.key === "no_issue");
    case "ok":
      return items.filter((d) => d.open && !needsFollowUp(d));
    case "closed":
      return items.filter((d) => !d.open && !!d.closedAt && Date.parse(d.closedAt) >= now - RECENT_DAYS * 86_400_000);
  }
}

// Links from before the filters were grouped (?outcome=…).
export function outcomeFilter(outcome: string | null): DiscussionFilter {
  const map: Record<string, DiscussionFilter> = { no_replies: "silent", unanswered: "answer", no_issue: "issue", closed: "closed", replied: "ok", linked: "ok", answered: "ok" };
  return map[outcome ?? ""] ?? "open";
}

export function discussionNeed(d: DiscussionItem): { need: string; detail: string; next: string } {
  const issues = d.linked.map((i) => `#${i.number}`).join(", ") || d.otherRefs.map((n) => `#${n}`).join(", ");
  if (!d.open) return { need: "Closed", detail: d.reason ?? "", next: "Nothing more to do here." };
  switch (d.outcome.key) {
    case "no_replies":
      return { need: "Needs a reply", detail: "Nobody but the author yet", next: "Reply on GitHub, even if it’s only to say who will look at it." };
    case "unanswered":
      return { need: "Needs an accepted answer", detail: "Replied, not answered", next: "Mark the reply that answers it, or ask what’s still missing." };
    case "no_issue":
      return d.replyCount === 0
        ? { need: "Needs a reply", detail: "No issue yet", next: "Reply on GitHub. If you want to do it, open an issue and link it in a reply." }
        : { need: "Needs an issue or a decision", detail: "Replied, no issue linked", next: "Open an issue and link it in a reply, or close it with the reason." };
    case "answered":
      return { need: "Answered", detail: d.answeredBy ? `by ${d.answeredBy}` : "", next: "It has an accepted answer, so it can be closed." };
    case "linked":
      return { need: "Linked to an issue", detail: issues, next: `The work continues in ${issues}.` };
    default:
      return { need: "Replied", detail: "", next: "The conversation is going. Close it when it’s settled." };
  }
}

// Business days since the last reply, like every other age here.
export const quietDays = (d: DiscussionItem, now: number, config: DeskConfig) =>
  d.lastReplyAt ? businessDaysBetween(Date.parse(d.lastReplyAt), now, config.calendar) : null;
