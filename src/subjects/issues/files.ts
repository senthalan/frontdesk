// public/data/issue-board.json — open issues, written only when the config
// has an `issues` block. Loaded by the page when the Issues view opens.

export const ISSUE_BOARD_VERSION = 2;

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
// projects); the page then shows the project's status as unknown.
export type ProjectInfo = {
  // The project's name in config `issues.projects`.
  name: string;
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
