// public/data/overview.json — what the Overview page shows for issues,
// discussions and the last 90 days of PRs, precomputed by the sync for every
// group and repo. It's small, so the landing page doesn't download the
// histories and boards (~300 KB gzipped for thunderid) to show a few counts.
//
// Only things that don't change between syncs go here: issue and discussion
// outcomes don't depend on the current time, and the 90-day and monthly
// figures are as of the sync. Open PRs, whose waits tick every minute, still
// come from pr-board.json and are derived in the browser.

import type { Outcome } from "../core/outcome";
import type { GroupStats } from "./pulls/insights";

export const OVERVIEW_VERSION = 1;
export const OVERVIEW_MONTHS = 12;

// Open items in one issue tab or discussion category, and how many of them
// have an outcome that asks for attention (warn or danger tone).
export type OpenSummary = { open: number; attention: { outcome: Outcome; n: number }[] };

export type OverviewScope = {
  pulls?: { recent: GroupStats; merged: number[] };
  issues?: { tabs: Record<string, OpenSummary>; opened: number[]; closed: number[] };
  discussions?: { categories: Record<string, OpenSummary>; posted: number[] };
};

export type OverviewFile = {
  version: typeof OVERVIEW_VERSION;
  generatedAt: string;
  // The last OVERVIEW_MONTHS calendar months, oldest first; every series
  // below has one value per month.
  months: string[];
  // By repo ("" = every repo), then by group key or "all".
  scopes: Record<string, Record<string, OverviewScope>>;
};
