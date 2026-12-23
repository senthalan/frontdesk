// What a subject gives the Insights page to draw. Each subject works out its
// own figures and wording (subjects/*/insights.ts); the page is the same for
// all of them. Pure.

import type { DeskConfig } from "./config";
import type { PeriodView } from "./periods";

export type Tone = "good" | "bad" | "flat";
export type Figure = { label: string; value: string; note: string; tone: Tone };

export type ChartColumn = {
  // One bar, or a pair (the second in the second colour). null = nothing to show.
  values: (number | null)[];
  text: string; // over the bar
  alt: string; // read out
  few: boolean; // too few items to trust; drawn faded
};
export type Chart = { title: string; line: string; columns: ChartColumn[]; max: number };

// main = this period, before = the one before it, second = the pair's other half.
export type SplitBar = { share: number; text: string; kind: "main" | "before" | "second" };
export type Split = { title: string; line: string; rows: { label: string; bars: SplitBar[] }[] };

export type InsightItem = { kind: "pr" | "issue" | "discussion"; id: string; number: number; title: string; author: string; note: string };
export type Cell = { value: string; was: string };

export type Insight = {
  headline: string;
  figures: Figure[];
  charts: Chart[];
  split: Split;
  list: { title: string; line: string; empty: string; items: InsightItem[] };
  table: { head: string[]; row: (group: string) => Cell[] };
  few: string; // the small print under the charts
  foot: string;
};

export type InsightInput = {
  config: DeskConfig;
  view: PeriodView;
  group: string; // a group key or "all"
  column: number; // the chart column picked
};

// Below this, a share or a median says more about luck than about the project.
export const FEW = 5;

// Against the period before. `better`: which way is good, or "flat" when
// neither is.
export function figure(
  label: string,
  now: number | null,
  before: number | null | undefined,
  text: (n: number) => string,
  better: "up" | "down" | "flat",
): Figure {
  if (now == null) return { label, value: "–", note: "", tone: "flat" };
  const value = text(now);
  if (before == null) return { label, value, note: "", tone: "flat" };
  // Compared as shown, so a change too small to see isn't called one.
  if (text(before) === value) return { label, value, note: "no change", tone: "flat" };
  const up = now > before;
  return { label, value, note: `${up ? "up" : "down"} from ${text(before)}`, tone: better === "flat" ? "flat" : up === (better === "up") ? "good" : "bad" };
}

export const cell = (now: number | null, before: number | null | undefined, text: (n: number) => string): Cell => ({
  value: now == null ? "–" : text(now),
  was: before == null ? "" : `was ${text(before)}`,
});

// One extreme column would flatten the rest: when the tallest is over three
// times the next, scale to the next and let the page cut it short.
export function chartMax(values: (number | null)[]): number {
  const s = values.filter((v): v is number => v != null).sort((a, b) => b - a);
  if (!s.length) return 1;
  return (s.length > 1 && s[1] > 0 && s[0] > s[1] * 3 ? s[1] * 1.25 : s[0]) || 1;
}

export const unitOf = (v: PeriodView) => (v.weekly ? "week" : "month");
export const inColumn = (title: string, v: PeriodView, column: number) =>
  v.weekly ? `${title}, ${v.columns[column].name}` : `${title} in ${v.columns[column].name}`;
export const periodText = (v: PeriodView) => v.label.charAt(0).toLowerCase() + v.label.slice(1);
