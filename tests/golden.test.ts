// Golden output of every pure derivation over the fixtures. Refactors and
// performance work must leave these files unchanged; a real behavior change
// updates them on purpose (npx vitest -u) and the diff shows up in review.

import { describe, expect, it } from "vitest";
import { derivePr } from "../src/subjects/pulls/derive";
import { deriveIssues } from "../src/subjects/issues/derive";
import { deriveDiscussions } from "../src/subjects/discussions/derive";
import { listPeople } from "../src/app/listPeople";
import type { Insight, InsightInput } from "../src/core/insight";
import { periodView, startColumn, within } from "../src/core/periods";
import { mergedPrs, prStats, pullInsight } from "../src/subjects/pulls/insights";
import { issueInsight, issueStats } from "../src/subjects/issues/insights";
import { discussionInsight } from "../src/subjects/discussions/insights";
import { filterDiscussions } from "../src/subjects/discussions/followup";
import { filterIssues } from "../src/subjects/issues/sorting";
import { buildOverview } from "../src/subjects/overview";
import { groupKeys } from "../src/core/groups";
import { config, discussionBoard, history, issueBoard, issueHistory, now, round, snap } from "./load";

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "number" ? round(x) : x), 1) + "\n";

const prs = snap.open.map((p) => derivePr(p, { now, config }));
const issues = deriveIssues(issueBoard, issueHistory, config, now);
const discussions = deriveDiscussions(discussionBoard, config, new Map(issues.map((i) => [i.id, i])), now);

describe("golden", () => {
  it("pull requests", async () => {
    const out = prs.map(({ timeline, labels, title, url, ...rest }) => rest);
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/prs.json");
  });

  it("issues", async () => {
    const out = issues.map((i) => ({
      id: i.id,
      group: i.group,
      kind: i.kind,
      tab: i.tab,
      outcome: i.outcome,
      ageDays: i.ageDays,
      idleDays: i.idleDays,
      reason: i.reason,
      highlights: i.highlights,
      roadmapAddedAt: i.roadmapAddedAt,
    }));
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/issues.json");
  });

  it("discussions", async () => {
    const out = discussions.map(({ linked, title, url, ...d }) => ({ ...d, linked: linked.map((i) => i.id) }));
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/discussions.json");
  });

  // Everything the Insights page draws, for a long and a short period.
  it("insights", async () => {
    const prs = mergedPrs(history, config);
    const out = Object.fromEntries(
      (["90d", "30d"] as const).map((period) => {
        const view = periodView(period, now, config.calendar.timezone, 0);
        const groups = ["all", ...groupKeys(config)];
        const all = (f: (input: InsightInput) => Insight) =>
          Object.fromEntries(
            groups.map((group) => {
              const x = f({ config, view, group, column: startColumn(view) });
              // Titles aren't the point here; ids are.
              return [group, { ...x, list: { ...x.list, items: x.list.items.map((i) => `${i.id} ${i.note}`) }, table: { head: x.table.head, rows: groups.map((g) => x.table.row(g)) } }];
            }),
          );
        return [period, { pulls: all((i) => pullInsight(prs, i)), issues: all((i) => issueInsight(issues, i)), discussions: all((i) => discussionInsight(discussions, i)) }];
      }),
    );
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/insights.json");
  });

  it("people", async () => {
    const out = listPeople(config, history, prs, null, issues, discussions);
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/people.json");
  });

  it("overview", async () => {
    const out = buildOverview(config, now, { history, issueBoard, issueHistory, discussionBoard });
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/overview.json");
  });

  // The Overview's precomputed counts must match what the views derive.
  it("overview agrees with the views", () => {
    const out = buildOverview(config, now, { history, issueBoard, issueHistory, discussionBoard });
    for (const g of ["all", ...groupKeys(config)]) {
      const scope = out.scopes[""][g];
      const mine = <T extends { group: string }>(xs: T[]) => xs.filter((x) => g === "all" || x.group === g);
      const s = scope.issues!;
      expect(s.open).toBe(filterIssues(mine(issues), "open", issueBoard, config, now).length);
      expect(s.toSort.type + s.toSort.triage + s.toSort.roadmap + s.toSort.rejected).toBe(filterIssues(mine(issues), "sort", issueBoard, config, now).length);
      expect(s.closed).toBe(filterIssues(mine(issues), "closed", issueBoard, config, now).length);
      // The last month's bar is today's count.
      expect(s.openByMonth[s.openByMonth.length - 1]).toBe(s.open);
      expect(scope.discussions!.open).toBe(mine(discussions).filter((d) => d.open).length);
      expect(scope.discussions!.followUp).toBe(filterDiscussions(mine(discussions), "followup", now).length);
      // And with Insights, for the same 90 days.
      const { now: span } = periodView("90d", now, config.calendar.timezone, 0);
      const inSpan = within(span);
      expect(scope.pulls!.recent).toEqual(prStats(mine(mergedPrs(history, config)).filter((p) => inSpan(p.mergedAt * 1000)), config));
      expect(issueStats(mine(issues), span, config)).toMatchObject({ opened: s.opened, closed: s.closed });
      expect(scope.pulls!.onTime[3]).toBe(scope.pulls!.recent.withinTarget);
      expect(scope.pulls!.onTime[2]).toBe(scope.pulls!.before.withinTarget);
    }
  });
});
