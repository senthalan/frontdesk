import { describe, expect, it } from "vitest";
import { daysOffText, daysText, durationText, shortHours } from "../src/core/format";
import { FEW, chartMax, figure } from "../src/core/insight";
import { COLUMNS, PERIODS, periodView, startColumn } from "../src/core/periods";
import { deriveDiscussions, type DiscussionItem } from "../src/subjects/discussions/derive";
import { DISCUSSION_FILTERS, discussionNeed, filterDiscussions, needsFollowUp, outcomeFilter } from "../src/subjects/discussions/followup";
import { deriveIssues } from "../src/subjects/issues/derive";
import { mergedPrs, prStats, pullInsight, responseSteps, type MergedPr } from "../src/subjects/pulls/insights";
import { config, discussionBoard, history, issueBoard, issueHistory, now } from "./load";

const tz = "Asia/Colombo";
const at = Date.parse("2026-12-23T05:00:00Z"); // 10:30 in Colombo
const DAY = 86_400_000;

describe("periods", () => {
  it("always has twelve columns that touch and end at or after now", () => {
    for (const { key } of PERIODS) {
      const v = periodView(key, at, tz, 0);
      expect(v.columns.length).toBe(COLUMNS);
      for (let i = 1; i < COLUMNS; i++) expect(v.columns[i].from).toBe(v.columns[i - 1].to);
      expect(v.columns[COLUMNS - 1].to).toBeGreaterThan(at);
    }
  });
  it("highlights the columns the period covers", () => {
    const n = Object.fromEntries(PERIODS.map(({ key }) => [key, periodView(key, at, tz, 0).columns.filter((c) => c.inPeriod).length]));
    expect(n).toEqual({ "14d": 2, "30d": 4, "60d": 9, "90d": 3, "6m": 6, "12m": 12, all: 12 });
  });
  it("uses weeks up to 60 days, months after", () => {
    expect(PERIODS.filter(({ key }) => periodView(key, at, tz, 0).weekly).map((p) => p.key)).toEqual(["14d", "30d", "60d"]);
    const w = periodView("14d", at, tz, 0);
    expect(w.columns[startColumn(w)]).toMatchObject({ label: "17 Dec", name: "17 Dec to 23 Dec" });
    const m = periodView("90d", at, tz, 0);
    expect(m.columns.map((c) => c.label).join(" ")).toBe("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec");
    expect(m.columns[startColumn(m)].name).toBe("November");
  });
  it("starts months at local midnight", () => {
    const dec = periodView("90d", at, tz, 0).columns[11];
    expect(new Date(dec.from).toISOString()).toBe("2026-11-30T18:30:00.000Z");
    // Across a clock change.
    const ny = periodView("12m", at, "America/New_York", 0).columns;
    expect(new Date(ny[2].from).toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(new Date(ny[3].from).toISOString()).toBe("2026-04-01T04:00:00.000Z");
  });
  it("compares only with a period the data fully covers", () => {
    expect(periodView("90d", at, tz, at - 181 * DAY).prev).not.toBe(null);
    expect(periodView("90d", at, tz, at - 179 * DAY).prev).toBe(null);
    expect(periodView("90d", at, tz, Infinity).prev).toBe(null);
    expect(periodView("all", at, tz, 0).prev).toBe(null);
  });
});

describe("wording", () => {
  it("never says 1 days", () => {
    expect([24, 24.4, 1.04, 23.6, 0.5, 34.5, 2400].map(durationText)).toEqual(["1 day", "1 day", "1 hour", "1 day", "under an hour", "1.4 days", "100 days"]);
    expect([1, 0.99, 0.5, 9.42, 47].map(daysText)).toEqual(["1 day", "1 day", "12 hours", "9.4 days", "47 days"]);
    expect([0.2, 7.4, 34.5].map(shortHours)).toEqual(["1h", "7h", "1.4d"]);
  });
  it("names the days a business day leaves out", () => {
    const cal = config.calendar;
    expect(daysOffText({ ...cal, weekend: ["sat", "sun"], holidays: [] })).toBe("Saturday and Sunday");
    expect(daysOffText({ ...cal, weekend: ["fri", "sat"], holidays: ["2026-12-25"] })).toBe("Friday, Saturday and 1 listed holiday");
    expect(daysOffText({ ...cal, weekend: [], holidays: [] })).toBe("");
  });
  it("calls a change that doesn't show no change", () => {
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    expect(figure("x", 0.701, 0.699, pct, "up")).toMatchObject({ note: "no change", tone: "flat" });
    expect(figure("x", 0.7, 0.83, pct, "up")).toMatchObject({ note: "down from 83%", tone: "bad" });
    expect(figure("x", 5, 3, String, "down").tone).toBe("bad");
    expect(figure("x", 5, null, String, "down").note).toBe("");
  });
  it("cuts one extreme column but not a real trend", () => {
    expect(chartMax([1, 2, 100])).toBe(2.5);
    expect(chartMax([10, 20, 30])).toBe(30);
    expect(chartMax([null, null])).toBe(1);
    expect(chartMax([null, 7])).toBe(7);
  });
});

describe("pull request insight", () => {
  const merged = (n: number, over: Partial<MergedPr> = {}): MergedPr[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `a/b#${i}`, repo: "a/b", number: i, title: "", url: "", author: "x", group: "community", mergedBy: null,
      createdAt: at / 1000 - 9000, mergedAt: at / 1000 - 3600, firstResponseH: 1, firstResponseDays: 0.1, timeToMergeH: 2, ...over,
    }));
  const headline = (xs: MergedPr[]) => pullInsight(xs, { config, view: periodView("90d", at, tz, 0), group: "all", column: 11 }).headline;
  const before = { mergedAt: at / 1000 - 100 * 86_400 };
  const none = { firstResponseH: null, firstResponseDays: null };
  it("counts a PR merged with no response as not on time", () => {
    expect(prStats([...merged(3), ...merged(1, none)], config).withinTarget).toBe(0.75);
  });
  it("doesn't draw conclusions from a handful", () => {
    expect(headline([])).toBe("No pull requests were merged in this period");
    expect(headline(merged(1))).toBe("Only 1 PR was merged in this period");
    expect(headline([...merged(10), ...merged(FEW - 1, { ...before, ...none })])).toBe("100% of first responses came on time");
  });
  it("says which way it moved", () => {
    expect(headline([...merged(5), ...merged(5, none), ...merged(10, before)])).toBe("First responses to PRs are getting slower");
    expect(headline([...merged(10), ...merged(10, before)])).toBe("First responses to PRs are holding steady");
  });
  it("puts every PR in exactly one response step", () => {
    const steps = responseSteps(config);
    for (const p of mergedPrs(history, config)) expect(steps.filter((s) => s.test(p)).length).toBe(1);
  });
});

describe("discussions", () => {
  const issues = deriveIssues(issueBoard, issueHistory, config, now);
  const items = deriveDiscussions(discussionBoard, config, new Map(issues.map((i) => [i.id, i])), now);
  it("splits open ones into follow-up and followed up", () => {
    const n = (f: "open" | "followup" | "ok") => filterDiscussions(items, f, now).length;
    expect(n("followup") + n("ok")).toBe(n("open"));
    expect(DISCUSSION_FILTERS.length).toBe(7);
  });
  it("has words for every one", () => {
    for (const d of items) {
      const { need, next } = discussionNeed(d);
      expect(need && next).toBeTruthy();
      expect(next).not.toContain("undefined");
    }
  });
  it("tells an idea nobody answered from one with no issue", () => {
    const d = (over: Partial<DiscussionItem>): DiscussionItem => ({ ...items[0], open: true, mode: "idea", outcome: { key: "no_issue", label: "", tone: "warn", open: true }, ...over });
    expect(needsFollowUp(d({}))).toBe(true);
    expect(discussionNeed(d({ replyCount: 0 })).need).toBe("Needs a reply");
    expect(discussionNeed(d({ replyCount: 2 })).need).toBe("Needs an issue or a decision");
  });
  it("keeps older ?outcome= links working", () => {
    expect(["no_replies", "no_issue", "unanswered", "linked", "closed", null].map(outcomeFilter)).toEqual(["silent", "issue", "answer", "ok", "closed", "open"]);
  });
});
