// Golden output of every pure derivation over the fixtures. Refactors and
// performance work must leave these files unchanged; a real behavior change
// updates them on purpose (npx vitest -u) and the diff shows up in review.

import { describe, expect, it } from "vitest";
import { derivePr } from "../src/subjects/pulls/derive";
import { deriveIssues, issueTabs } from "../src/subjects/issues/derive";
import { deriveDiscussions } from "../src/subjects/discussions/derive";
import { listPeople } from "../src/app/listPeople";
import { PERIODS } from "../src/core/stats";
import { computeTrends } from "../src/subjects/pulls/insights";
import { computeIssueTrends } from "../src/subjects/issues/insights";
import { computeDiscussionTrends } from "../src/subjects/discussions/insights";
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

  it("trends", async () => {
    const out = {
      prs: PERIODS.map((p) => computeTrends(history, config, now, p.key)),
      issues: ["all", ...issueTabs(config.issues!).map((t) => t.key)].map((k) => computeIssueTrends(issues, config, now, "all", k)),
      issues90d: computeIssueTrends(issues, config, now, "90d", "all"),
      discussions: ["all", ...Object.keys(config.discussions!.categories)].map((c) =>
        computeDiscussionTrends(discussions, config, now, "all", c),
      ),
    };
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/trends.json");
  });

  it("people", async () => {
    const out = listPeople(config, history, prs, null, issues, discussions);
    await expect(json(out)).toMatchFileSnapshot("__snapshots__/people.json");
  });
});
