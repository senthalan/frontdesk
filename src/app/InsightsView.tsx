import { Suspense, lazy, useEffect, useState } from "react";
import type { Period } from "../core/stats";
import { enabledSubjects, type SubjectKey } from "../subjects";
import { inRepo, useDesk } from "./desk";
import { GroupBar, SubjectTabs } from "./GroupBar";
import { useUrlState } from "./url";

const PrTrends = lazy(() => import("../subjects/pulls/views/PrTrends"));
const IssueTrends = lazy(() => import("../subjects/issues/views/IssueTrends"));
const DiscussionTrends = lazy(() => import("../subjects/discussions/views/DiscussionTrends"));

// Insights: one subject at a time (tabs at the top, like the discussion
// category tabs), sharing the period and
// the group and repo filters.
export default function TrendsView() {
  const desk = useDesk();
  const { config, group, repo, now, need, prs, open } = desk;
  const subjects = enabledSubjects(config);
  const [subjectS, setSubject] = useUrlState("subject", subjects[0]?.key ?? "prs", { valid: (v) => subjects.some((s) => s.key === v) });
  const subject = subjectS as SubjectKey;
  const [period, setPeriod] = useState<Period>("12m");

  useEffect(() => need(subject === "prs" ? ["history"] : [subject]), [need, subject]);

  const common = { config, group, now, period, onPeriod: setPeriod };
  return (
    <>
      {subjects.length > 1 && (
        <SubjectTabs
          label="Trends subject"
          tabs={subjects.map((s) => ({ key: s.key, label: s.trendsLabel }))}
          value={subject}
          onChange={setSubject}
        />
      )}
      <GroupBar />
      <div className="space-y-5">
        <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
          {subject === "issues" ? (
            <IssueTrends
              {...common}
              items={desk.issuesLoaded ? inRepo(desk.issues, repo) : null}
              board={desk.issueBoard}
              error={desk.issueError}
              onOpenIssue={(id) => open({ kind: "issue", id })}
            />
          ) : subject === "discussions" ? (
            <DiscussionTrends
              {...common}
              // Ideas need the issues in before they can be judged.
              items={desk.discussionsLoaded ? inRepo(desk.discussions, repo) : null}
              error={desk.discussionError}
              onOpenDiscussion={(id) => open({ kind: "discussion", id })}
            />
          ) : (
            <PrTrends
              {...common}
              history={desk.history}
              error={desk.historyError}
              repo={repo || null}
              onOpenPr={(pr) => open({ kind: "merged", pr })}
            />
          )}
        </Suspense>
      </div>
    </>
  );
}
