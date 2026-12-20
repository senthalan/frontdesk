// Shape of public/data/pr-board.json — written by scripts/sync.ts, read by
// the browser. Everything the page needs is in this one file.

import type { PrDeskConfig } from "./config";

export const SNAPSHOT_VERSION = 4;

export type RawPrEvent =
  | { kind: "commit"; at: string; merge: boolean }
  | { kind: "force_push"; at: string; actor: string | null }
  | { kind: "review"; at: string; actor: string; state: string }
  | { kind: "comment"; at: string; actor: string }
  | { kind: "ready"; at: string }
  | { kind: "dismissed"; at: string; previousState: string | null };

export type RawPr = {
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  isDraft: boolean;
  additions: number;
  deletions: number;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  maintainerCanModify: boolean;
  ciState: string | null;
  labels: { name: string; color: string }[];
  requestedReviewers: string[];
  latestReviews: { author: string; state: string; at: string }[];
  timeline: RawPrEvent[];
  // From state carried across syncs (GitHub has no event for these).
  // conflictSince is null when the conflict predates tracking.
  conflictSince: string | null;
  conflictResolvedAt: string | null;
};

export type Snapshot = {
  version: typeof SNAPSHOT_VERSION;
  generatedAt: string;
  // "owner/name" of the repo hosting this desk (from GITHUB_REPOSITORY in CI),
  // used for "edit the config" links.
  host: string | null;
  config: PrDeskConfig;
  open: RawPr[];
};

// public/data/history.json — every merged PR, kept compact. Backfilled once
// (resumable across runs), then extended with new merges each sync. Loaded by
// the page separately from pr-board.json, for the Trends view.
//
// Row: [number, title, author, createdAt, mergedAt, mergedBy, firstResponseAt]
// with times as Unix seconds (firstResponseAt null when nobody but the author
// and bots ever responded).
export type HistoryRow = [number, string, string, number, number, string | null, number | null];

export type RepoHistory = {
  // Start time of the last sync that walked recent merges; the next sync
  // only fetches PRs updated after this.
  syncedAt: string;
  // Cursor for the one-time backfill (oldest first). null once complete.
  backfillCursor: string | null;
  backfilled: boolean;
  rows: HistoryRow[];
};

export const HISTORY_VERSION = 1;

export type HistoryFile = {
  version: typeof HISTORY_VERSION;
  generatedAt: string;
  repos: Record<string, RepoHistory>;
};

// Carried between syncs in public/data/state.json (CI restores it from the
// previously deployed site). Keyed by "owner/name#number".
export type SyncState = {
  version: 2;
  // m: mergeability last seen (C = conflicting, M = mergeable).
  prs: Record<string, { m?: "C" | "M"; conflictSince?: string; conflictResolvedAt?: string }>;
};

// public/data/issue-board.json — open issues, written only when the config
// has an `issues` block. Loaded by the page when the Issues view opens.

export const ISSUE_BOARD_VERSION = 1;

// An item on one of the configured (public) projects. Items on any other
// project never reach this file.
export type RawProjectItem = {
  project: number;
  addedAt: string;
  // Single-select values by field name (only the fields in the config).
  fields: Record<string, string>;
};

export type RawIssue = {
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  issueType: string | null;
  labels: { name: string; color: string }[];
  milestone: string | null;
  assignees: string[];
  comments: number;
  reactions: number;
  linkedPrs: { number: number; state: "OPEN" | "MERGED" | "CLOSED"; url: string }[];
  projects: RawProjectItem[];
};

// What the sync learned about a configured project. `ok` is false when the
// token couldn't read it (the built-in Actions token can't read org
// projects); the page then shows roadmap/triage status as unknown.
export type ProjectInfo = {
  role: "roadmap" | "triage";
  owner: string;
  number: number;
  ok: boolean;
  title: string | null;
  url: string | null;
  // Options of the status field, in board order.
  statusOptions: string[];
  error?: string;
};

export type IssueBoard = {
  version: typeof ISSUE_BOARD_VERSION;
  generatedAt: string;
  projects: ProjectInfo[];
  open: RawIssue[];
};

// public/data/issue-history.json — every closed issue, compact; carried
// between syncs like history.json.
//
// Row: [number, title, author, createdAt, closedAt, stateReason, issueType,
// labels, roadmapAddedAt] with times in Unix seconds. stateReason is
// "C" (completed), "N" (not planned) or "D" (duplicate).
export type IssueHistoryRow = [number, string, string, number, number, "C" | "N" | "D", string | null, string[], number | null];

export type RepoIssueHistory = {
  syncedAt: string;
  backfillCursor: string | null;
  backfilled: boolean;
  rows: IssueHistoryRow[];
};

export const ISSUE_HISTORY_VERSION = 1;

export type IssueHistoryFile = {
  version: typeof ISSUE_HISTORY_VERSION;
  generatedAt: string;
  repos: Record<string, RepoIssueHistory>;
};

// public/data/discussion-board.json — every discussion (open and closed) in
// the configured categories, written only when the config has a
// `discussions` block. Small enough to refetch whole on every sync.

export const DISCUSSION_BOARD_VERSION = 1;

export type RawDiscussion = {
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  closed: boolean;
  closedAt: string | null;
  // RESOLVED, OUTDATED or DUPLICATE when closed.
  stateReason: string | null;
  upvotes: number;
  answeredAt: string | null;
  answeredBy: string | null;
  // Every comment and reply, oldest first (bots are filtered by the page).
  replies: { at: string; author: string }[];
  // Issue numbers referenced in comments and replies — not the description,
  // which usually links related work rather than a follow-up issue. Some may
  // be PRs or discussions; the page keeps only those it knows as issues.
  refs: number[];
};

export type DiscussionBoard = {
  version: typeof DISCUSSION_BOARD_VERSION;
  generatedAt: string;
  discussions: RawDiscussion[];
};
