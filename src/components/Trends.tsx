import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { PrDeskConfig } from "../lib/config";
import { groupLabel } from "../lib/derive";
import {
  computeTrends,
  mergedInMonth,
  type MonthPr,
  type Period,
  type Trends as TrendsData,
} from "../lib/trends";
import type { HistoryFile, IssueBoard } from "../lib/snapshot";
import type { IssueItem } from "../lib/issues";
import type { DiscussionItem } from "../lib/discussions";
import { Avatar, formatHours } from "./Parts";
import { ChartCard, MedianLineChart, PeriodPicker, StackedMonthChart, Tile, groupSeries, monthLabel, pct } from "./Charts";
import { IssueTrends } from "./IssueTrends";
import { DiscussionTrends } from "./DiscussionTrends";

const ALL = "all";

export type TrendSubject = "prs" | "issues" | "discussions";
export const TREND_SUBJECTS: { key: TrendSubject; label: string }[] = [
  { key: "prs", label: "Pull requests" },
  { key: "issues", label: "Issues" },
  { key: "discussions", label: "Discussions" },
];

export function trendSubjects(config: PrDeskConfig) {
  return TREND_SUBJECTS.filter(
    (s) => s.key === "prs" || (s.key === "issues" && config.issues) || (s.key === "discussions" && config.discussions),
  );
}

// Above the group tabs, like the issue kind and discussion category tabs.
export function TrendSubjectTabs({
  config,
  subject,
  onSubject,
}: {
  config: PrDeskConfig;
  subject: TrendSubject;
  onSubject: (s: TrendSubject) => void;
}) {
  const subjects = trendSubjects(config);
  if (subjects.length < 2) return null;
  return (
    <nav className="flex flex-wrap gap-1 border-b border-border mb-3" aria-label="Trends subject">
      {subjects.map((s) => (
        <button
          key={s.key}
          onClick={() => onSubject(s.key)}
          aria-pressed={subject === s.key}
          className={`px-3 py-2 text-sm -mb-px border-b-2 ${
            subject === s.key ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"
          }`}
        >
          {s.label}
        </button>
      ))}
    </nav>
  );
}

// Trends: one subject at a time (pull requests, issues, discussions), sharing
// the period, the group tabs and the repo filter.
export function Trends({
  subject,
  history,
  error,
  config,
  group,
  repo,
  now,
  onOpenPr,
  issues,
  issueBoard,
  issuesError,
  discussions,
  discussionsError,
  onOpenIssue,
  onOpenDiscussion,
}: {
  subject: TrendSubject;
  history: HistoryFile | null;
  error: string | null;
  config: PrDeskConfig;
  group: string;
  repo: string | null;
  now: number;
  onOpenPr: (pr: MonthPr) => void;
  // null while loading
  issues: IssueItem[] | null;
  issueBoard: IssueBoard | null;
  issuesError: string | null;
  discussions: DiscussionItem[] | null;
  discussionsError: string | null;
  onOpenIssue: (id: string) => void;
  onOpenDiscussion: (id: string) => void;
}) {
  const [period, setPeriod] = useState<Period>("12m");
  const active = trendSubjects(config).some((s) => s.key === subject) ? subject : "prs";
  const common = { config, group, now, period, onPeriod: setPeriod };

  return (
    <div className="space-y-5">
      {active === "issues" ? (
        <IssueTrends {...common} items={issues} board={issueBoard} error={issuesError} onOpenIssue={onOpenIssue} />
      ) : active === "discussions" ? (
        <DiscussionTrends {...common} items={discussions} error={discussionsError} onOpenDiscussion={onOpenDiscussion} />
      ) : (
        <PrTrends {...common} history={history} error={error} repo={repo} onOpenPr={onOpenPr} />
      )}
    </div>
  );
}

function PrTrends({
  history,
  error,
  config,
  group,
  repo,
  now,
  period,
  onPeriod,
  onOpenPr,
}: {
  history: HistoryFile | null;
  error: string | null;
  config: PrDeskConfig;
  group: string;
  repo: string | null;
  now: number;
  period: Period;
  onPeriod: (p: Period) => void;
  onOpenPr: (pr: MonthPr) => void;
}) {
  const [showTable, setShowTable] = useState(false);
  const [month, setMonth] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const monthPrs = useMemo(
    () => (history && month ? mergedInMonth(history, config, month, group, repo) : []),
    [history, config, month, group, repo],
  );
  const selectMonth = (m: string) => setMonth((cur) => (cur === m ? null : m));
  // Bring the list into view once it has rendered for the chosen month.
  useEffect(() => {
    if (month) listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [month]);
  const data = useMemo(() => (history ? computeTrends(history, config, now, period, repo) : null), [history, config, now, period, repo]);

  const { all, series } = groupSeries(config, group);

  if (error) return <div className="bg-panel border border-border rounded p-6 text-sm text-muted">Couldn&apos;t load history: {error}</div>;
  if (!history || !data) return <div className="bg-panel border border-border rounded p-6 text-sm text-muted">Loading merged-PR history…</div>;

  const stats = data.byGroup[group === ALL ? "all" : group];
  const incomplete = Object.entries(history.repos).filter(([, h]) => !h.backfilled).map(([r]) => r);
  const since = data.firstMergedAt ? new Date(data.firstMergedAt * 1000).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : null;

  return (
    <div className="space-y-5">
      <PeriodPicker
        period={period}
        onPeriod={onPeriod}
        note={
          <>
            {data.totalMerged.toLocaleString()} merged PRs in history{since ? ` since ${since}` : ""}
            {incomplete.length > 0 && ` · still backfilling ${incomplete.join(", ")}`}
          </>
        }
      />

      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="Merged" value={stats ? stats.merged.toLocaleString() : "0"} />
        <Tile label="First response · median" value={formatHours(stats?.medianFirstResponseH ?? null)} />
        <Tile label="First response · p90" value={formatHours(stats?.p90FirstResponseH ?? null)} />
        <Tile
          label={`Responded within ${config.targets.firstReviewDays}d`}
          value={pct(stats?.withinTarget ?? null)}
          hint="Share of merged PRs whose first review or comment came within the first-review target (business days)"
        />
        <Tile label="Time to merge · median" value={formatHours(stats?.medianTimeToMergeH ?? null)} />
      </section>

      <ChartCard
        title="Merged pull requests per month"
        hint="Click a month to list the PRs merged in it; click a PR for details and its author's group."
        series={series}
        empty={data.months.length ? null : "No merged PRs in this period."}
      >
        <StackedMonthChart
          months={data.months.map((m) => ({ month: m.month, values: m.merged }))}
          series={series}
          selected={month}
          onSelect={selectMonth}
          ariaLabel="Merged pull requests per month"
          noun="merged"
        />
      </ChartCard>

      <ChartCard
        title="Median time to first response"
        hint="From opening to the first review or comment by someone other than the author, for PRs merged that month."
        series={series}
        empty={data.months.length ? null : "No merged PRs in this period."}
      >
        <MedianLineChart
          months={data.months.map((m) => ({ month: m.month, median: m.medianFirstResponseH, n: m.responded }))}
          series={series}
          selected={month}
          onSelect={selectMonth}
          ariaLabel="Median time to first response per month, in days"
          unit="hours"
        />
      </ChartCard>

      {month && (
        <section ref={listRef} className="bg-panel border border-border rounded scroll-mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3 pb-2">
            <h2 className="text-sm font-semibold">
              {monthPrs.length} PR{monthPrs.length === 1 ? "" : "s"} merged in {monthLabel(month, true)}
              {group !== ALL ? <span className="font-normal text-muted"> · {groupLabel(config, group)}</span> : null}
            </h2>
            <button onClick={() => setMonth(null)} className="text-xs text-muted underline hover:text-fg">
              Close
            </button>
          </div>
          {monthPrs.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted">No PRs from this group were merged that month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]">
                <thead className="text-muted text-xs border-y border-border">
                  <tr>
                    <th className="text-left font-normal px-3 py-2">Pull request</th>
                    <th className="text-left font-normal px-3 py-2 w-48">Author</th>
                    <th className="text-left font-normal px-3 py-2 w-24">Merged</th>
                    <th className="text-right font-normal px-3 py-2 w-28">First response</th>
                    <th className="text-right font-normal px-3 py-2 w-28">Time to merge</th>
                  </tr>
                </thead>
                <tbody>
                  {monthPrs.map((p) => (
                    <tr
                      key={`${p.repo}#${p.number}`}
                      tabIndex={0}
                      onClick={() => onOpenPr(p)}
                      onKeyDown={(e) => e.key === "Enter" && onOpenPr(p)}
                      className="border-b border-border last:border-b-0 align-top hover:bg-bg/60 cursor-pointer focus:outline-none focus-visible:bg-bg/60"
                    >
                      <td className="px-3 py-2 min-w-0">
                        <div className="truncate max-w-[480px]" title={p.title}>
                          <span className="text-muted font-mono text-xs mr-1.5">
                            {config.repos.length > 1 ? p.repo.split("/")[1] : ""}#{p.number}
                          </span>
                          {p.title}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <span className="flex items-center gap-1.5">
                          <Avatar login={p.author} size={16} />
                          <span className="font-mono truncate">@{p.author}</span>
                        </span>
                        {group === ALL && <span className="text-muted">{groupLabel(config, p.group)}</span>}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted whitespace-nowrap" title={new Date(p.mergedAt * 1000).toLocaleString()}>
                        {new Date(p.mergedAt * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        {p.mergedBy ? <span className="block">by @{p.mergedBy}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs">{p.firstResponseH == null ? "none" : formatHours(p.firstResponseH)}</td>
                      <td className="px-3 py-2 text-right font-mono text-xs">{formatHours(p.timeToMergeH)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {group === ALL && (
        <section className="bg-panel border border-border rounded overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="text-muted text-xs border-b border-border">
              <tr>
                <th className="text-left font-normal px-3 py-2">Group</th>
                <th className="text-right font-normal px-3 py-2">Merged</th>
                <th className="text-right font-normal px-3 py-2">First response · median</th>
                <th className="text-right font-normal px-3 py-2">First response · p90</th>
                <th className="text-right font-normal px-3 py-2">Within {config.targets.firstReviewDays}d</th>
                <th className="text-right font-normal px-3 py-2">Time to merge · median</th>
              </tr>
            </thead>
            <tbody>
              {all.map((s) => {
                const g = data.byGroup[s.key];
                return (
                  <tr key={s.key} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2">
                      <span className="inline-block h-2 w-2 rounded-full mr-2" style={{ background: s.color }} />
                      {s.label}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{g?.merged ?? 0}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatHours(g?.medianFirstResponseH ?? null)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatHours(g?.p90FirstResponseH ?? null)}</td>
                    <td className="px-3 py-2 text-right font-mono">{pct(g?.withinTarget ?? null)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatHours(g?.medianTimeToMergeH ?? null)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <div>
        <button onClick={() => setShowTable((v) => !v)} className="text-xs text-muted underline hover:text-fg" aria-expanded={showTable}>
          {showTable ? "Hide" : "Show"} monthly data
        </button>
        {showTable && (
          <div className="mt-2 bg-panel border border-border rounded overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-muted border-b border-border">
                <tr>
                  <th className="text-left font-normal px-3 py-2">Month</th>
                  {series.map((s) => (
                    <Fragment key={s.key}>
                      <th className="text-right font-normal px-3 py-2">{s.label} merged</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} first response (median)</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.months.slice().reverse().map((m) => (
                  <tr key={m.month} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-1.5">{monthLabel(m.month, true)}</td>
                    {series.map((s) => (
                      <Fragment key={s.key}>
                        <td className="px-3 py-1.5 text-right font-mono">{m.merged[s.key] ?? 0}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatHours(m.medianFirstResponseH[s.key] ?? null)}</td>
                      </Fragment>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
