import { describe, expect, it } from "vitest";
import { businessDaysBetween } from "../src/core/calendar";
import { classifyAuthor } from "../src/core/groups";
import { derivePr } from "../src/subjects/pulls/derive";
import { parseConfig } from "../src/core/config";
import type { RawPr, RawPrEvent } from "../src/subjects/pulls/files";

const config = parseConfig({
  repos: ["acme/widget"],
  groups: [{ key: "core", label: "Core", members: ["alice", "bob"] }],
  community: { members: ["carol"] },
  bots: ["acme-bot"],
  calendar: { timezone: "UTC", weekend: ["sat", "sun"], holidays: ["2026-03-04"] },
});

// Monday 2026-03-02 00:00 UTC.
const MON = Date.UTC(2026, 2, 2);
const at = (days: number) => new Date(MON + days * 86_400_000).toISOString();

function pr(over: Partial<RawPr> = {}, timeline: RawPrEvent[] = []): RawPr {
  return {
    repo: "acme/widget",
    number: 1,
    title: "t",
    url: "u",
    author: "dave",
    createdAt: at(0),
    updatedAt: at(0),
    isDraft: false,
    additions: 1,
    deletions: 1,
    mergeable: "MERGEABLE",
    reviewDecision: null,
    maintainerCanModify: false,
    ciState: null,
    labels: [],
    requestedReviewers: [],
    latestReviews: [],
    timeline,
    conflictSince: null,
    conflictResolvedAt: null,
    ...over,
  };
}

const derive = (p: RawPr, nowDays = 1) => derivePr(p, { now: MON + nowDays * 86_400_000, config });

describe("business days", () => {
  it("skips the weekend", () => {
    // Friday noon → Monday noon is one business day.
    expect(businessDaysBetween(MON - 2.5 * 86_400_000, MON + 0.5 * 86_400_000, config.calendar)).toBeCloseTo(1);
  });
  it("skips holidays", () => {
    // Monday 00:00 → Thursday 00:00 with Wednesday 2026-03-04 a holiday.
    expect(businessDaysBetween(MON, MON + 3 * 86_400_000, config.calendar)).toBeCloseTo(2);
  });
  it("is zero for a backwards span", () => {
    expect(businessDaysBetween(MON + 1, MON, config.calendar)).toBe(0);
  });
  it("uses the configured timezone's local days", () => {
    const colombo = { timezone: "Asia/Colombo", weekend: ["sat" as const, "sun" as const], holidays: [] };
    // Saturday 00:00 Colombo = Friday 18:30 UTC: Fri 18:30 → Sat 00:00 UTC is
    // 5.5 h of Friday in UTC, but all of it is Saturday in Colombo.
    const from = Date.UTC(2026, 2, 6, 18, 30);
    expect(businessDaysBetween(from, Date.UTC(2026, 2, 7), colombo)).toBe(0);
    expect(businessDaysBetween(from, Date.UTC(2026, 2, 7), config.calendar)).toBeCloseTo(5.5 / 24);
  });
});

describe("groups", () => {
  it("uses member lists, community wins, others are community by default", () => {
    expect(classifyAuthor("Alice", config)).toEqual({ group: "core", source: "member" });
    expect(classifyAuthor("carol", config)).toEqual({ group: "community", source: "member" });
    expect(classifyAuthor("zed", config)).toEqual({ group: "community", source: "default" });
  });
});

describe("stages", () => {
  it("draft", () => {
    expect(derive(pr({ isDraft: true })).stage).toBe("draft");
  });

  it("new: nobody but the author or a bot acted", () => {
    const d = derive(pr({}, [{ kind: "comment", at: at(0.1), actor: "acme-bot" }, { kind: "comment", at: at(0.2), actor: "dave" }]));
    expect(d.stage).toBe("new");
    expect(d.turn).toBe("reviewer");
    expect(d.since).toBe(at(0));
    expect(d.slaDays).toBe(2);
  });

  it("new waits from ready-for-review, not creation", () => {
    expect(derive(pr({}, [{ kind: "ready", at: at(0.5) }])).since).toBe(at(0.5));
  });

  it("on_author after a review", () => {
    const d = derive(pr({}, [{ kind: "review", at: at(0.5), actor: "alice", state: "COMMENTED" }]));
    expect(d.stage).toBe("on_author");
    expect(d.onUs).toBe(false);
    expect(d.sla).toBeNull();
    expect(d.reviewers).toEqual(["alice"]);
  });

  it("updated from the author's first action after the last review", () => {
    const d = derive(
      pr({}, [
        { kind: "comment", at: at(0.2), actor: "alice" },
        { kind: "commit", at: at(0.4), merge: false },
        { kind: "commit", at: at(0.6), merge: false },
      ]),
    );
    expect(d.stage).toBe("updated");
    expect(d.since).toBe(at(0.4));
    expect(d.commenters).toEqual(["alice"]);
  });

  it("approved, then approved_conflict, then conflict", () => {
    const approved = { reviewDecision: "APPROVED" as const, latestReviews: [{ author: "bob", state: "APPROVED", at: at(0.5) }] };
    expect(derive(pr(approved)).stage).toBe("approved");
    const ac = derive(pr({ ...approved, mergeable: "CONFLICTING", conflictSince: at(0.7), maintainerCanModify: true }));
    expect(ac.stage).toBe("approved_conflict");
    expect(ac.turn).toBe("team");
    expect(ac.since).toBe(at(0.7));
    expect(derive(pr({ mergeable: "CONFLICTING" })).stage).toBe("conflict");
  });

  it("an unknown conflict start isn't 'now'", () => {
    const d = derive(pr({ mergeable: "CONFLICTING", conflictSince: null }));
    expect(d.since).toBe(at(0));
  });

  it("approval without required reviews counts unless changes are requested", () => {
    const one = [{ author: "bob", state: "APPROVED", at: at(0.5) }];
    expect(derive(pr({ latestReviews: one })).stage).toBe("approved");
    const blocked = [...one, { author: "alice", state: "CHANGES_REQUESTED", at: at(0.6) }];
    expect(derive(pr({ latestReviews: blocked })).stage).not.toBe("approved");
  });

  it("SLA warns past half the target and breaches past it", () => {
    expect(derive(pr(), 0.5).sla).toBe("ok");
    expect(derive(pr(), 1.5).sla).toBe("warn");
    // Monday → next Monday is 5 business days.
    expect(derive(pr(), 7).sla).toBe("breach");
  });

  it("badges", () => {
    const d = derive(
      pr({}, [
        { kind: "review", at: at(0.2), actor: "alice", state: "CHANGES_REQUESTED" },
        { kind: "force_push", at: at(0.4), actor: "dave" },
      ]),
    );
    expect(d.badges.rebased).toBe(true);
  });
});
