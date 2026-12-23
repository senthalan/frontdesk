// The queue: which PRs each filter shows, how the list is split, and what a
// row says a PR needs. Pure; the Overview counts with the same rules.

import type { DerivedPr } from "./derive";

export type QueueFilter = "us" | "past" | "approved" | "unassigned" | "first" | "again" | "author" | "drafts";

export const QUEUE_FILTERS: { key: QueueFilter; label: string }[] = [
  { key: "us", label: "Waiting on us" },
  { key: "past", label: "Past target" },
  { key: "approved", label: "Approved" },
  { key: "unassigned", label: "No reviewer yet" },
  { key: "first", label: "First review" },
  { key: "again", label: "Another look" },
  { key: "author", label: "Waiting on author" },
  { key: "drafts", label: "Drafts" },
];

export const isApproved = (p: DerivedPr) => p.stage === "approved" || p.stage === "approved_conflict";

// Our turn, and nobody has reviewed it or been asked to.
export const isUnassigned = (p: DerivedPr) =>
  p.onUs && !p.requestedReviewers.length && !p.reviewers.length && !p.approvers.length;

export const checksFailing = (p: DerivedPr) => p.ciState === "FAILURE" || p.ciState === "ERROR";

const TESTS: Record<QueueFilter, (p: DerivedPr) => boolean> = {
  us: (p) => p.onUs,
  past: (p) => p.sla === "breach",
  approved: isApproved,
  unassigned: isUnassigned,
  first: (p) => p.stage === "new",
  again: (p) => p.stage === "updated",
  author: (p) => p.stage === "on_author" || p.stage === "conflict",
  drafts: (p) => p.stage === "draft",
};

export const inFilter = (prs: DerivedPr[], f: QueueFilter) => prs.filter(TESTS[f]);

// Links from before the filters were renamed (?stage=…).
export const STAGE_FILTER: Record<string, QueueFilter> = {
  new: "first",
  updated: "again",
  approved: "approved",
  approved_conflict: "approved",
  on_author: "author",
  conflict: "author",
  draft: "drafts",
};

// Text search: number, title, author, labels, and anyone on the review side,
// so a name finds the PRs that person is reviewing or was asked to.
export function matchesSearch(p: DerivedPr, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  const people = [p.author, ...p.requestedReviewers, ...p.reviewers, ...p.approvers];
  return `#${p.number} ${p.title} ${p.repo} ${people.join(" ")} ${p.labels.map((l) => l.name).join(" ")}`.toLowerCase().includes(q.replace(/^@/, ""));
}

const byWait = (a: DerivedPr, b: DerivedPr) =>
  a.onUs && b.onUs ? (b.waitingBusinessDays ?? 0) - (a.waitingBusinessDays ?? 0) : (b.waitingDays ?? 0) - (a.waitingDays ?? 0);

export type QueueSection = {
  key: "stuck" | "past" | "ok" | "author" | "drafts";
  title: string;
  prs: DerivedPr[];
  // Rows shown before "Show more"; 0 = closed until opened.
  shown: number;
};

export function queueSections(prs: DerivedPr[], filter: QueueFilter): QueueSection[] {
  const list = inFilter(prs, filter).sort(byWait);
  const section = (key: QueueSection["key"], title: string, xs: DerivedPr[], shown: number): QueueSection => ({ key, title, prs: xs, shown });
  const out: QueueSection[] =
    filter === "author" || filter === "drafts"
      ? [section(filter, filter === "author" ? "Waiting on the author" : "Drafts", list, 25)]
      : (() => {
          const stuck = (p: DerivedPr) => p.stage === "approved_conflict";
          // Approved work blocked only by a conflict is pinned first, even
          // when only the author can fix it.
          const pinned = filter === "us" ? prs.filter(stuck).sort(byWait) : list.filter(stuck);
          const rest = list.filter((p) => !stuck(p));
          return [
            section("stuck", "Approved, blocked by conflicts", pinned, 8),
            section("past", "Past target", rest.filter((p) => p.sla === "breach"), 8),
            section("ok", "Within target", rest.filter((p) => p.sla !== "breach"), 8),
            ...(filter === "us" ? [section("author", "Waiting on the author", inFilter(prs, "author").sort(byWait), 0)] : []),
          ];
        })();
  return out.filter((s) => s.prs.length > 0);
}

// What happens next, in a few words. The About page explains these same words.
export const NEEDS = {
  first: "Needs a first review",
  again: "Needs another look",
  merge: "Ready to merge",
  checks: "Fix checks, then merge",
  resolve: "Resolve conflicts, then merge",
  respond: "Author to respond",
  conflict: "Author to fix conflicts",
  draft: "Still a draft",
};

export function prNeed(p: DerivedPr): string {
  switch (p.stage) {
    case "new":
      return NEEDS.first;
    case "updated":
      return NEEDS.again;
    case "approved":
      return checksFailing(p) ? NEEDS.checks : NEEDS.merge;
    case "approved_conflict":
      return p.turn === "team" ? NEEDS.resolve : `${NEEDS.conflict}, then merge`;
    case "conflict":
      return NEEDS.conflict;
    case "on_author":
      return NEEDS.respond;
    case "draft":
      return NEEDS.draft;
  }
}

const some = (logins: string[]) => logins[0] + (logins.length > 1 ? ` +${logins.length - 1}` : "");

// Who's on it. "" when nobody is (the page says "No reviewer yet" if it's our turn).
export function prWho(p: DerivedPr): string {
  if (isApproved(p) && p.approvers.length) return `Approved by ${some(p.approvers)}`;
  if (p.stage === "new" && p.requestedReviewers.length) return `Asked ${some(p.requestedReviewers)}`;
  if (p.reviewers.length) return `Reviewed by ${some(p.reviewers)}`;
  if (p.requestedReviewers.length) return `Asked ${some(p.requestedReviewers)}`;
  if (p.commenters.length) return `Comment from ${some(p.commenters)}`;
  return "";
}

const days = (d: number) => {
  const n = Math.round(d);
  return n < 1 ? "less than a day" : `${n} day${n === 1 ? "" : "s"}`;
};

export function prDue(p: DerivedPr): { text: string; tone: "danger" | "warn" | "neutral" } {
  if (p.stage === "draft") return { text: "since the last activity", tone: "neutral" };
  if (!p.onUs || p.slaDays == null || p.waitingBusinessDays == null) return { text: "on the author", tone: "neutral" };
  const over = p.waitingBusinessDays - p.slaDays;
  if (over > 0) return { text: `${days(over)} over target`, tone: "danger" };
  return { text: `${days(-over)} left`, tone: p.sla === "warn" ? "warn" : "neutral" };
}
