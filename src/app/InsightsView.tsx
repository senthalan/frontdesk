import { useEffect, useMemo, useState } from "react";
import { groupKeys } from "../core/groups";
import type { Insight, SplitBar, Tone } from "../core/insight";
import { PERIODS, periodView, startColumn, type PeriodKey } from "../core/periods";
import { enabledSubjects, type SubjectKey } from "../subjects";
import { discussionInsight } from "../subjects/discussions/insights";
import { issueInsight } from "../subjects/issues/insights";
import { mergedPrs, pullInsight } from "../subjects/pulls/insights";
import { ColumnChart } from "../ui/ColumnChart";
import { EmptyList, FIELD, PageTitle } from "../ui/FilterBar";
import { ALL, inRepo, useDesk } from "./desk";
import { GroupBar } from "./GroupBar";
import { PanelLink } from "./links";
import { useUrlState } from "./url";

const TONE: Record<Tone, string> = { good: "text-ok-fg", bad: "text-danger-fg", flat: "text-muted" };
const BAR: Record<SplitBar["kind"], string> = { main: "bg-accent", before: "bg-bar", second: "bg-bar-2" };
const SHOWN = 5;
const MORE = 20;

// How the project responds over time: one subject, one period, one group, and
// always the same page. Each subject works out its own figures and wording
// (subjects/*/insights.ts); this only draws them.
export default function InsightsView() {
  const desk = useDesk();
  const { config, group, repo, now, need, history, labelOf } = desk;
  const subjects = enabledSubjects(config);
  const [subjectS, setSubject] = useUrlState("subject", subjects[0]?.key ?? "prs", { valid: (v) => subjects.some((s) => s.key === v) });
  const subject = subjectS as SubjectKey;
  const [periodS, setPeriod] = useUrlState("period", "90d", { valid: (v) => PERIODS.some((p) => p.key === v) });
  const period = periodS as PeriodKey;
  useEffect(() => need(subject === "prs" ? ["history"] : [subject]), [need, subject]);

  const merged = useMemo(() => (history ? mergedPrs(history, config, repo || null) : null), [history, config, repo]);
  const issues = useMemo(() => (desk.issuesLoaded && desk.issueHistoryLoaded ? inRepo(desk.issues, repo) : null), [desk.issues, desk.issuesLoaded, desk.issueHistoryLoaded, repo]);
  const discussions = useMemo(() => (desk.discussionsLoaded ? inRepo(desk.discussions, repo) : null), [desk.discussions, desk.discussionsLoaded, repo]);
  const ready = subject === "prs" ? merged : subject === "issues" ? issues : discussions;

  // While old PRs or issues are still being collected, an earlier period would
  // look emptier than it was, so nothing is compared.
  const collecting = desk.backfilling[subject === "prs" ? "pulls" : "issues"] && subject !== "discussions";
  const view = useMemo(() => {
    const starts =
      subject === "prs"
        ? merged?.map((p) => p.mergedAt * 1000)
        : (subject === "issues" ? issues : discussions)?.map((x) => Date.parse(x.createdAt));
    const first = collecting || !starts?.length ? Infinity : starts.reduce((a, b) => Math.min(a, b));
    return periodView(period, now, config.calendar.timezone, first);
  }, [subject, merged, issues, discussions, collecting, period, now, config]);

  // The column picked, kept while the charts keep the same columns.
  const [picked, setPicked] = useState<{ weekly: boolean; column: number } | null>(null);
  const column = picked && picked.weekly === view.weekly ? picked.column : startColumn(view);

  const insight = useMemo<Insight | null>(() => {
    const input = { config, view, group, column };
    if (subject === "prs") return merged && pullInsight(merged, input);
    if (subject === "issues") return issues && issueInsight(issues, input);
    return discussions && discussionInsight(discussions, input);
  }, [subject, merged, issues, discussions, config, view, group, column]);

  const error = subject === "prs" ? desk.historyError : subject === "issues" ? desk.issueError : desk.discussionError;
  if (!ready || !insight) {
    return (
      <>
        <GroupBar />
        <EmptyList>{error ? `Couldn’t load the history: ${error}` : "Loading…"}</EmptyList>
      </>
    );
  }

  const scope = group === ALL || !config.groups.length ? "The whole project" : labelOf(group);
  const label = view.label.charAt(0).toLowerCase() + view.label.slice(1);
  const last = view.columns[view.columns.length - 1];
  const groups = groupKeys(config);
  const cut = insight.charts.some((c) => c.columns.some((x) => x.values.some((v) => v != null && v > c.max)));
  const few = insight.charts.some((c) => c.columns.some((x) => x.few && x.values.some((v) => v != null)));
  const pick = (i: number) => setPicked({ weekly: view.weekly, column: i });

  return (
    <>
      <GroupBar />
      <PageTitle title={insight.headline}>
        {scope}, {label}
        {view.prev ? `, compared with ${view.before}.` : "."}
        {!view.prev && period !== "all" && (collecting ? " Older items are still being collected, so nothing is compared yet." : " The data doesn’t go back far enough to compare with an earlier period.")}
      </PageTitle>

      <div className="mb-7 flex flex-wrap gap-2.5">
        {subjects.length > 1 && (
          <div role="group" aria-label="Subject" className="flex rounded border border-border bg-panel">
            {subjects.map((s) => (
              <button
                key={s.key}
                onClick={() => setSubject(s.key)}
                aria-pressed={subject === s.key}
                className={`h-[34px] px-3 rounded-[3px] text-sm ${subject === s.key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
              >
                {s.insightsLabel}
              </button>
            ))}
          </div>
        )}
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period" className={FIELD}>
          {PERIODS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
      </div>

      <dl className={`mb-10 pt-4 border-t border-fg grid grid-cols-2 gap-x-8 gap-y-5 ${insight.figures.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {insight.figures.map((f) => (
          <div key={f.label} className="flex flex-col">
            <dt className="text-sm">{f.label}</dt>
            <dd className="mt-1 text-2xl sm:text-[32px] leading-tight font-semibold tracking-tight tabular-nums">{f.value}</dd>
            <dd className={`mt-0.5 text-sm ${TONE[f.tone]}`}>{f.note}</dd>
          </div>
        ))}
      </dl>

      <div className="grid md:grid-cols-2 gap-x-12 gap-y-9">
        {insight.charts.map((c) => (
          <ColumnChart key={c.title} chart={c} columns={view.columns} picked={column} onPick={pick} />
        ))}
      </div>
      <p className="mt-3 mb-10 text-xs text-muted">
        {view.weekly
          ? "Each column is seven days, named by its first day. Blue marks the weeks in the period you picked."
          : `Blue marks the period you picked, and ${last.name} isn’t over yet.`}{" "}
        {few && insight.few} {cut && "A bar with a gap near the top is cut short, so the others stay readable."}
      </p>

      <div className="mb-11 grid md:grid-cols-2 gap-x-12 gap-y-9">
        <section className="min-w-0">
          <h2 className="text-lg font-semibold">{insight.split.title}</h2>
          <p className="mb-3 text-sm text-muted">{insight.split.line}</p>
          {insight.split.rows.length === 0 && <p className="py-3 border-t border-border text-sm text-muted">Nothing in this period.</p>}
          {insight.split.rows.map((r) => (
            <div key={r.label} className="py-2 border-t border-border grid grid-cols-[110px_minmax(0,1fr)] sm:grid-cols-[124px_minmax(0,1fr)] gap-3 items-center text-sm">
              <span className="[overflow-wrap:anywhere]">{r.label}</span>
              <span>
                {r.bars.map((b) => (
                  <span key={b.kind} className="grid grid-cols-[minmax(0,1fr)_84px] gap-2 items-center">
                    <span className={`h-2.5 rounded-r-[3px] ${BAR[b.kind]}`} style={{ width: `${b.share * 100}%` }} />
                    <span className={`text-xs tabular-nums ${b.kind === "main" ? "" : "text-muted"}`}>{b.text}</span>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </section>
        <ItemList key={`${subject} ${group} ${repo} ${view.weekly} ${column}`} list={insight.list} pickMore={view.weekly ? "week" : "month"} />
      </div>

      {groups.length > 1 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">By group</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] table-fixed text-sm tabular-nums">
              <thead className="text-xs text-muted">
                <tr className="[&>th]:border-t [&>th]:border-border [&>th]:py-2 [&>th]:pr-2 [&>th]:text-left [&>th]:font-normal">
                  <th scope="col" className="w-[24%]">Group</th>
                  {insight.table.head.map((h) => (
                    <th key={h} scope="col">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[ALL, ...groups].map((g) => (
                  <tr key={g} className="[&>*]:border-t [&>*]:border-border [&>*]:py-3 [&>*]:pr-2 [&>*]:align-top">
                    <th scope="row" className={`text-left ${g === group ? "font-bold" : "font-normal"}`}>
                      {g === ALL ? "The whole project" : labelOf(g)}
                    </th>
                    {insight.table.row(g).map((c, i) => (
                      <td key={insight.table.head[i]}>
                        {c.value}
                        <div className="mt-0.5 text-xs text-muted">{c.was}</div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="mt-5 text-xs text-muted">{insight.foot}</p>
    </>
  );
}

// The items behind the picked column.
function ItemList({ list, pickMore }: { list: Insight["list"]; pickMore: string }) {
  const { multiRepo } = useDesk();
  const [n, setN] = useState(SHOWN);
  const ids = list.items.map((i) => i.id);
  const left = list.items.length - n;
  return (
    <section className="min-w-0" aria-live="polite">
      <h2 className="text-lg font-semibold">{list.title}</h2>
      <p className="mb-3 text-sm text-muted">
        {list.line} Pick another {pickMore} in a chart.
      </p>
      {list.items.length === 0 ? (
        <p className="py-3 border-t border-border text-sm">{list.empty}</p>
      ) : (
        <ul>
          {list.items.slice(0, n).map((i) => (
            <li key={i.id} className="relative py-2 border-t border-border flex justify-between gap-4 text-sm hover:bg-panel">
              <span className="min-w-0">
                <PanelLink row panel={{ kind: i.kind, id: i.id }} list={ids} className="font-medium [overflow-wrap:anywhere]">
                  {i.title}
                </PanelLink>
                <span className="block text-xs text-muted">
                  {multiRepo && i.id.split("#")[0].split("/")[1]}#{i.number} by {i.author}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{i.note}</span>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && (
        <button onClick={() => setN(n + MORE)} className="py-2 text-sm text-accent hover:underline">
          Show {left > MORE ? `${MORE} more of ${left}` : `${left} more`}
        </button>
      )}
    </section>
  );
}
