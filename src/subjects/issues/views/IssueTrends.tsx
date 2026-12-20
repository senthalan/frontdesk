import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { DeskConfig } from "../../../core/config";
import { groupLabel } from "../../../core/groups";
import type { Period } from "../../../core/stats";
import { issueTabs, projectInfo, roadmapProject, type IssueItem } from "../derive";
import type { IssueBoard } from "../files";
import { computeIssueTrends, issuesInMonth } from "../insights";
import { ChartCard, MedianLineChart, PeriodPicker, Segmented, StackedMonthChart, Tile, groupSeries, monthLabel, pct } from "../../../ui/Charts";
import { Avatar, OutcomePill, formatSpan } from "../../../ui/Parts";

const ALL = "all";

export function IssueTrends({
  config,
  group,
  now,
  period,
  onPeriod,
  items,
  board,
  error,
  onOpenIssue,
}: {
  config: DeskConfig;
  group: string;
  now: number;
  period: Period;
  onPeriod: (p: Period) => void;
  items: IssueItem[] | null;
  board: IssueBoard | null;
  error: string | null;
  onOpenIssue: (id: string) => void;
}) {
  const tabs = useMemo(() => issueTabs(config.issues!), [config]);
  const kinds = useMemo(() => [{ key: ALL, label: "All kinds" }, ...tabs.map((t) => ({ key: t.key, label: t.label }))], [tabs]);
  const [kind, setKind] = useState<string>(ALL);
  const mode = tabs.find((t) => t.key === kind)?.mode ?? null;
  const [sel, setSel] = useState<{ month: string; which: "opened" | "closed" } | null>(null);
  const [showTable, setShowTable] = useState(false);
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (sel) listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [sel]);

  const data = useMemo(() => (items ? computeIssueTrends(items, config, now, period, kind) : null), [items, config, now, period, kind]);
  const picked = useMemo(
    () => (items && sel ? issuesInMonth(items, config, sel.month, sel.which, group, kind) : []),
    [items, config, sel, group, kind],
  );

  if (!items || !data) {
    return (
      <div className="bg-panel border border-border rounded p-6 text-sm text-muted">
        {error ? `Couldn't load issues: ${error}` : "Loading issues…"}
      </div>
    );
  }

  const { all, series } = groupSeries(config, group);
  const stats = data.byGroup[group === ALL ? "all" : group];
  const sum = (r: Record<string, number>) => series.reduce((n, s) => n + (r[s.key] ?? 0), 0);
  const sharedMax = Math.max(1, ...data.months.flatMap((m) => [sum(m.opened), sum(m.closed)]));
  const netRows = (month: string) => {
    const m = data.months.find((x) => x.month === month);
    if (!m) return [];
    const o = sum(m.opened);
    const c = sum(m.closed);
    return [
      { label: "Opened", value: String(o) },
      { label: "Closed", value: String(c) },
      { label: "Net", value: `${o - c > 0 ? "+" : ""}${o - c}` },
    ];
  };
  const select = (which: "opened" | "closed") => (month: string) =>
    setSel((cur) => (cur?.month === month && cur.which === which ? null : { month, which }));
  const roadmapName = roadmapProject(config.issues!);
  const roadmap = projectInfo(board, roadmapName);
  const showClose = kind === ALL || mode === "fix";
  const showRoadmap = !!roadmapName && (kind === ALL || mode === "roadmap");
  const names = (m: string) => tabs.filter((t) => t.mode === m).map((t) => t.label.toLowerCase()).join(" and ") || "none";
  const fixTabs = names("fix");
  const roadmapTabs = names("roadmap");
  const empty = data.months.length ? null : "No issues opened or closed in this period.";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} onPeriod={onPeriod} note="Opened, closed and roadmap counts by when they happened" />
        <Segmented label="Kind" options={kinds} value={kind} onChange={(k) => { setKind(k); setSel(null); }} />
      </div>

      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="Opened" value={(stats?.opened ?? 0).toLocaleString()} sub={`${stats?.openNow ?? 0} open now`} />
        <Tile label="Closed as done" value={(stats?.closedDone ?? 0).toLocaleString()} />
        <Tile
          label="Not planned"
          value={pct(stats?.notPlannedShare ?? null)}
          sub={`${stats?.notPlanned ?? 0} of ${stats?.closed ?? 0} closed`}
          hint="Share of closed issues closed as not planned or as duplicates"
        />
        <Tile
          label="Time to close · median"
          value={formatSpan(stats?.medianCloseDays ?? null)}
          sub={`${stats?.closeN ?? 0} closed · business days`}
          hint={`From opening to closed as done, for ${fixTabs}`}
        />
        <Tile
          label="Time to roadmap · median"
          value={roadmap && !roadmap.ok ? "—" : formatSpan(stats?.medianRoadmapDays ?? null)}
          sub={roadmap && !roadmap.ok ? "roadmap project unreadable" : `${stats?.roadmapN ?? 0} added · business days`}
          hint={`From opening to being added to the roadmap project, for ${roadmapTabs}`}
        />
      </section>

      <ChartCard title="Issues opened per month" hint="Click a month to list the issues opened in it." series={series} empty={empty}>
        <StackedMonthChart
          months={data.months.map((m) => ({ month: m.month, values: m.opened }))}
          series={series}
          selected={sel?.which === "opened" ? sel.month : null}
          onSelect={select("opened")}
          ariaLabel="Issues opened per month"
          noun="opened"
          yMax={sharedMax}
          extraRows={netRows}
        />
      </ChartCard>

      <ChartCard
        title="Issues closed per month"
        hint="Closed as done or not planned, on the same scale as opened. Click a month to list the issues closed in it."
        series={series}
        empty={empty}
      >
        <StackedMonthChart
          months={data.months.map((m) => ({ month: m.month, values: m.closed }))}
          series={series}
          selected={sel?.which === "closed" ? sel.month : null}
          onSelect={select("closed")}
          ariaLabel="Issues closed per month"
          noun="closed"
          yMax={sharedMax}
          extraRows={netRows}
        />
      </ChartCard>

      {showClose && (
        <ChartCard
          title="Median time to close"
          hint="Business days from opening to closed as done, for bugs and improvements closed that month."
          series={series}
          empty={empty}
        >
          <MedianLineChart
            months={data.months.map((m) => ({ month: m.month, ...m.close }))}
            series={series}
            selected={sel?.which === "closed" ? sel.month : null}
            onSelect={select("closed")}
            ariaLabel="Median business days to close per month"
            unit="days"
          />
        </ChartCard>
      )}

      {showRoadmap && (
        <ChartCard
          title="Median time to roadmap"
          hint={`Business days from opening to being added to ${roadmap?.title ?? "the roadmap project"}, for feature requests added that month.`}
          series={series}
          empty={roadmap && !roadmap.ok ? "The sync couldn't read the roadmap project." : empty}
        >
          <MedianLineChart
            months={data.months.map((m) => ({ month: m.month, ...m.roadmap }))}
            series={series}
            selected={null}
            onSelect={() => {}}
            ariaLabel="Median business days to the roadmap per month"
            unit="days"
          />
        </ChartCard>
      )}

      {sel && (
        <section ref={listRef} className="bg-panel border border-border rounded scroll-mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3 pb-2">
            <h2 className="text-sm font-semibold">
              {picked.length} issue{picked.length === 1 ? "" : "s"} {sel.which} in {monthLabel(sel.month, true)}
              {group !== ALL ? <span className="font-normal text-muted"> · {groupLabel(config, group)}</span> : null}
            </h2>
            <button onClick={() => setSel(null)} className="text-xs text-muted underline hover:text-fg">Close</button>
          </div>
          {picked.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted">None from this group that month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px] table-fixed">
                <thead className="text-muted text-xs border-y border-border">
                  <tr>
                    <th className="text-left font-normal px-3 py-2">Issue</th>
                    <th className="text-left font-normal px-3 py-2 w-44">Author</th>
                    <th className="text-left font-normal px-3 py-2 w-44">Outcome</th>
                    <th className="text-right font-normal px-3 py-2 w-20">Age</th>
                  </tr>
                </thead>
                <tbody>
                  {picked.map((i) => (
                    <tr
                      key={i.id}
                      tabIndex={0}
                      onClick={() => onOpenIssue(i.id)}
                      onKeyDown={(e) => e.key === "Enter" && onOpenIssue(i.id)}
                      className="border-b border-border last:border-b-0 align-top hover:bg-bg/60 cursor-pointer focus:outline-none focus-visible:bg-bg/60"
                    >
                      <td className="px-3 py-2 min-w-0">
                        <div className="truncate" title={i.title}>
                          <span className="text-muted font-mono text-xs mr-1.5">{config.repos.length > 1 ? i.repo.split("/")[1] : ""}#{i.number}</span>
                          {i.title}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <span className="flex items-center gap-1.5">
                          <Avatar login={i.author} size={16} />
                          <span className="font-mono truncate">@{i.author}</span>
                        </span>
                        {group === ALL && <span className="text-muted">{groupLabel(config, i.group)}</span>}
                      </td>
                      <td className="px-3 py-2"><OutcomePill outcome={i.outcome} /></td>
                      <td className="px-3 py-2 text-right font-mono text-xs">{formatSpan(i.ageDays)}</td>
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
          <table className="w-full text-sm min-w-[680px]">
            <thead className="text-muted text-xs border-b border-border">
              <tr>
                <th className="text-left font-normal px-3 py-2">Group</th>
                <th className="text-right font-normal px-3 py-2">Opened</th>
                <th className="text-right font-normal px-3 py-2">Closed as done</th>
                <th className="text-right font-normal px-3 py-2">Not planned</th>
                <th className="text-right font-normal px-3 py-2">Open now</th>
                <th className="text-right font-normal px-3 py-2">Time to close · median</th>
                <th className="text-right font-normal px-3 py-2">Time to roadmap · median</th>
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
                    <td className="px-3 py-2 text-right font-mono">{g?.opened ?? 0}</td>
                    <td className="px-3 py-2 text-right font-mono">{g?.closedDone ?? 0}</td>
                    <td className="px-3 py-2 text-right font-mono">{pct(g?.notPlannedShare ?? null)}</td>
                    <td className="px-3 py-2 text-right font-mono">{g?.openNow ?? 0}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatSpan(g?.medianCloseDays ?? null)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatSpan(g?.medianRoadmapDays ?? null)}</td>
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
                      <th className="text-right font-normal px-3 py-2">{s.label} opened</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} closed</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} not planned</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} time to close</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} time to roadmap</th>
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
                        <td className="px-3 py-1.5 text-right font-mono">{m.opened[s.key] ?? 0}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{m.closed[s.key] ?? 0}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{m.notPlanned[s.key] ?? 0}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatSpan(m.close.median[s.key] ?? null)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatSpan(m.roadmap.median[s.key] ?? null)}</td>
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
export default IssueTrends;
