import { Pill } from "../../../ui/Parts";
import type { IssueItem } from "../derive";

export function IssueBadges({ issue }: { issue: IssueItem }) {
  const mergedFix = issue.open && issue.linkedPrs.some((p) => p.state === "MERGED") && !issue.linkedPrs.some((p) => p.state === "OPEN");
  return (
    <>
      {issue.highlights.map((h) => (
        <Pill key={h} tone={/critical|blocker|highest/i.test(h) ? "danger" : "neutral"}>{h}</Pill>
      ))}
      {mergedFix && (
        <Pill tone="warn" title="A linked pull request was merged, but the issue is still open">fix merged, still open</Pill>
      )}
      {issue.milestone && <Pill tone="neutral" title="Milestone">{issue.milestone}</Pill>}
    </>
  );
}
