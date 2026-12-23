// The Overview's sentence about how things are going, for the whole project or
// one group. Pure, so the wording rules can be tested.

import type { OverviewScope } from "../subjects/overview-file";

// Percentage points of on-time responses that count as a change.
const MOVED = 5;
// Fewer merged PRs than this and one or two of them move the figures a lot.
export const FEW = 30;

export const pct = (x: number) => Math.round(x * 100);

// Points up or down against the 90 days before; null without both.
export function onTimeChange(s: OverviewScope): number | null {
  const now = s.pulls?.recent.withinTarget;
  const before = s.pulls?.before.withinTarget;
  return now == null || before == null ? null : pct(now) - pct(before);
}

type Part = { text: string; good: boolean };

function response(s: OverviewScope): Part | null {
  const d = onTimeChange(s);
  if (d == null) return null;
  if (d <= -MOVED) return { text: "we’re responding more slowly", good: false };
  if (d >= MOVED) return { text: "we’re responding faster", good: true };
  return { text: "on-time responses are holding steady", good: true };
}

function backlog(s: OverviewScope): Part | null {
  const i = s.issues;
  if (!i || i.opened + i.closed === 0) return null;
  const net = i.opened - i.closed;
  // Within a tenth of what came in is level.
  if (net > i.opened * 0.1) return { text: "the issue backlog is growing", good: false };
  if (-net > i.opened * 0.1) return { text: "the issue backlog is shrinking", good: true };
  return { text: "the issue backlog is level", good: true };
}

export function verdict(s: OverviewScope): string {
  const parts = [response(s), backlog(s)].filter((p): p is Part => p != null);
  if (!parts.length) return "Not enough history to compare yet";
  const text = parts.length === 1 ? parts[0].text : `${parts[0].text}, ${parts[0].good === parts[1].good ? "and" : "but"} ${parts[1].text}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
