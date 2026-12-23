// The rules behind the lists: what each filter shows, how sections split, and
// what a row says.

import { describe, expect, it } from "vitest";
import { verdict } from "../src/app/verdict";
import { deriveIssues, type IssueItem } from "../src/subjects/issues/derive";
import { ISSUE_FILTERS, filterIssues, issueBucket, issueNeed, outcomeFilter, sortReason } from "../src/subjects/issues/sorting";
import type { OverviewScope } from "../src/subjects/overview-file";
import { derivePr, type DerivedPr } from "../src/subjects/pulls/derive";
import { inFilter, isUnassigned, matchesSearch, prDue, prNeed, queueSections } from "../src/subjects/pulls/queue";
import { config, issueBoard, issueHistory, now, snap } from "./load";

const prs = snap.open.map((p) => derivePr(p, { now, config }));
const issues = deriveIssues(issueBoard, issueHistory, config, now);
const pr = (over: Partial<DerivedPr>): DerivedPr => ({ ...prs[0], ...over });

describe("PR queue", () => {
  it("puts every non-draft in exactly one section", () => {
    const ids = queueSections(prs, "us").flatMap((s) => s.prs.map((p) => p.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(prs.filter((p) => p.stage !== "draft").length);
  });
  it("splits what's on us into past and within target", () => {
    for (const s of queueSections(prs, "us")) {
      if (s.key === "past") expect(s.prs.every((p) => p.sla === "breach")).toBe(true);
      if (s.key === "ok") expect(s.prs.every((p) => p.onUs && p.sla !== "breach")).toBe(true);
    }
  });
  it("pins approved PRs with conflicts first, even on the author's turn", () => {
    const stuck = pr({ id: "x#1", stage: "approved_conflict", onUs: false, turn: "author", sla: null });
    expect(queueSections([...prs, stuck], "us")[0]).toMatchObject({ key: "stuck" });
    expect(queueSections([stuck], "approved")[0].prs).toEqual([stuck]);
    expect(inFilter([stuck], "author")).toEqual([]);
  });
  it("counts a PR as unassigned only when nobody was asked or reviewed", () => {
    const base = { onUs: true, requestedReviewers: [], reviewers: [], approvers: [] };
    expect(isUnassigned(pr(base))).toBe(true);
    expect(isUnassigned(pr({ ...base, requestedReviewers: ["a"] }))).toBe(false);
    expect(isUnassigned(pr({ ...base, onUs: false }))).toBe(false);
  });
  it("finds PRs by reviewer", () => {
    const p = pr({ requestedReviewers: ["octocat"] });
    expect(matchesSearch(p, "@Octocat")).toBe(true);
    expect(matchesSearch(p, "nobody-here")).toBe(false);
  });
  it("says what an approved PR needs", () => {
    expect(prNeed(pr({ stage: "approved", ciState: "SUCCESS" }))).toBe("Ready to merge");
    expect(prNeed(pr({ stage: "approved", ciState: "FAILURE" }))).toBe("Fix checks, then merge");
  });
  it("words the time left and over", () => {
    const on = (d: number, sla: DerivedPr["sla"]) => prDue(pr({ stage: "new", onUs: true, slaDays: 2, waitingBusinessDays: d, sla }));
    expect(on(14, "breach")).toEqual({ text: "12 days over target", tone: "danger" });
    expect(on(2.2, "breach").text).toBe("less than a day over target");
    expect(on(1.1, "warn")).toEqual({ text: "1 day left", tone: "warn" });
  });
});

describe("issue sorting", () => {
  it("puts every open issue in exactly one bucket", () => {
    const open = issues.filter((i) => i.open);
    const sum = (["sort", "plan", "none"] as const).reduce((n, f) => n + filterIssues(issues, f, issueBoard, config, now).length, 0);
    expect(sum).toBe(open.length);
  });
  it("has words for every issue", () => {
    for (const i of issues) {
      const { need, next } = issueNeed(i, issueBoard, config);
      expect(need && next).toBeTruthy();
    }
  });
  const at = (key: string, over: Partial<IssueItem> = {}): IssueItem => ({
    ...issues.find((i) => i.open)!,
    kind: "bug",
    mode: "fix",
    project: "triage",
    linkedPrs: [],
    outcome: { key, label: "", tone: "neutral", open: true },
    ...over,
  });
  it("counts the triage board's first column as not triaged", () => {
    const [first, second] = issueBoard.projects.find((p) => p.name === "triage")!.statusOptions;
    expect(sortReason(at(`triage:${first}`), issueBoard, config)).toBe("triage");
    expect(sortReason(at("triage:"), issueBoard, config)).toBe("triage");
    expect(sortReason(at(`triage:${second}`), issueBoard, config)).toBe(null);
    expect(issueBucket(at(`triage:${second}`), issueBoard, config)).toBe("plan");
  });
  it("treats an open PR as in review", () => {
    const linkedPrs = [{ number: 1, state: "OPEN", url: "" }] as unknown as IssueItem["linkedPrs"];
    expect(issueBucket(at("task", { kind: "task", project: null, linkedPrs }), issueBoard, config)).toBe("plan");
    expect(issueBucket(at("task", { kind: "task", project: null }), issueBoard, config)).toBe("none");
  });
  it("keeps older ?outcome= links working", () => {
    expect(["untriaged", "needs_type", "fix_in_review", "closed_done", "triage:To Triage", null].map(outcomeFilter)).toEqual(["triage", "type", "plan", "closed", "open", "open"]);
    expect(ISSUE_FILTERS.length).toBe(7);
  });
});

describe("overview verdict", () => {
  const stats = (withinTarget: number | null) => ({ merged: 50, responded: 50, medianFirstResponseH: 1, p90FirstResponseH: 1, medianTimeToMergeH: 1, withinTarget });
  const scope = (now: number | null, before: number | null, opened: number, closed: number): OverviewScope => ({
    pulls: { recent: stats(now), before: stats(before), onTime: [] },
    issues: { open: 1, toSort: { type: 0, triage: 0, roadmap: 0, rejected: 0 }, opened, closed, openByMonth: [] },
  });
  it("joins two bad or two good parts with and, mixed ones with but", () => {
    expect(verdict(scope(0.7, 0.83, 100, 50))).toBe("We’re responding more slowly, and the issue backlog is growing");
    expect(verdict(scope(0.61, 0.6, 49, 26))).toBe("On-time responses are holding steady, but the issue backlog is growing");
    expect(verdict(scope(0.9, 0.8, 50, 100))).toBe("We’re responding faster, and the issue backlog is shrinking");
    expect(verdict(scope(0.7, 0.8, 100, 95))).toBe("We’re responding more slowly, but the issue backlog is level");
  });
  it("copes with missing history or subjects", () => {
    expect(verdict(scope(0.7, null, 0, 0))).toBe("Not enough history to compare yet");
    expect(verdict({ issues: scope(1, 1, 10, 0).issues })).toBe("The issue backlog is growing");
    expect(verdict({})).toBe("Not enough history to compare yet");
  });
});
