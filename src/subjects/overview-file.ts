// public/data/overview.json — the Overview's figures for issues, discussions
// and how PRs were answered, precomputed by the sync for every group and repo.
// It's small, so the landing page doesn't download the histories and boards
// (~300 KB gzipped for thunderid) to show a few numbers.
//
// Only things that don't change between syncs go here: outcomes don't depend
// on the current time, and the 90-day and monthly figures are as of the sync.
// Open PRs, whose waits tick every minute, still come from pr-board.json and
// are derived in the browser.

import type { SortReason } from "./issues/sorting";
import type { GroupStats } from "./pulls/insights";

export const OVERVIEW_VERSION = 2;
export const OVERVIEW_MONTHS = 12;
export const PERIOD_DAYS = 90;
export const OVERVIEW_PERIODS = 4;

export type OverviewScope = {
  // One per period in `periods`, oldest first; the last is the latest 90 days
  // and the one before it what that's compared with.
  pulls?: { recent: GroupStats; before: GroupStats; onTime: (number | null)[] };
  issues?: {
    open: number;
    // Open issues still to be sorted, by reason (see issues/sorting.ts).
    toSort: Record<SortReason, number>;
    // In the latest 90 days.
    opened: number;
    closed: number;
    // Open at the end of each month in `months` (now, for the last one).
    openByMonth: number[];
  };
  // followUp: open with no reply, no accepted answer or no linked issue.
  discussions?: { open: number; followUp: number };
};

export type OverviewFile = {
  version: typeof OVERVIEW_VERSION;
  generatedAt: string;
  // The last OVERVIEW_MONTHS calendar months ("2026-12"), oldest first.
  months: string[];
  // Start and end (ISO) of the last OVERVIEW_PERIODS 90-day periods.
  periods: { from: string; to: string }[];
  // By repo ("" = every repo), then by group key or "all".
  scopes: Record<string, Record<string, OverviewScope>>;
};
