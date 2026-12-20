// public/data/discussion-board.json — every discussion (open and closed) in
// the configured categories, written only when the config has a
// `discussions` block.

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
  // For the incremental sync: when everything was last fetched, and the
  // categories and bots then (a change forces a full fetch).
  fullAt?: string;
  signature?: string;
  discussions: RawDiscussion[];
};
