import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { PrDeskConfig } from "../../../core/config";
import { groupLabel } from "../../../core/groups";
import type { Period } from "../../../core/stats";
import type { DiscussionItem } from "../derive";
import { computeDiscussionTrends, discussionsInMonth } from "../insights";
import { ChartCard, MedianLineChart, PeriodPicker, Segmented, StackedMonthChart, Tile, groupSeries, monthLabel, pct } from "../../../ui/Charts";
import { Avatar, OutcomePill, formatSpan } from "../../../ui/Parts";

const ALL = "all";
const share = (n: number, of: number) => (of ? n / of : null);

export function DiscussionTrends({
  config,
  group,
  now,
  period,
  onPeriod,
  items,
  error,
  onOpenDiscussion,
}: {
  config: PrDeskConfig;
  group: string;
  now: number;
  period: Period;
  onPeriod: (p: Period) => void;
  items: DiscussionItem[] | null;
  error: string | null;
  onOpenDiscussion: (id: string) => void;
}) {
  const modes = config.discussions?.categories ?? {};
  const categories = useMemo(() => [{ key: ALL, label: "All categories" }, ...Object.keys(modes).map((c) => ({ key: c, label: c }))], [modes]);
  const [category, setCategory] = useState<string>(ALL);
  const [month, setMonth] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (month) listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [month]);

  const data = useMemo(
    () => (items ? computeDiscussionTrends(items, config, now, period, category) : null),
    [items, config, now, period, category],
  );
  const picked = useMemo(
    () => (items && month ? discussionsInMonth(items, config, month, group, category) : []),
    [items, config, month, group, category],
  );

  if (!items || !data) {
    return (
      <div className="bg-panel border border-border rounded p-6 text-sm text-muted">
        {error ? `Couldn't load discussions: ${error}` : "Loading discussions…"}
      </div>
    );
  }

  const { all, series } = groupSeries(config, group);
  const stats = data.byGroup[group === ALL ? "all" : group];
  // Q&A and Ideas tiles only where those categories are in view.
  const inView = (mode: string) => Object.entries(modes).some(([c, m]) => m === mode && (category === ALL || category === c));
  const selectMonth = (m: string) => setMonth((cur) => (cur === m ? null : m));
  const empty = data.months.length ? null : "No discussions posted in this period.";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} onPeriod={onPeriod} note="Counted by the month a discussion was posted" />
        <Segmented label="Category" options={categories} value={category} onChange={(c) => { setCategory(c); setMonth(null); }} />
      </div>

      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="Posted" value={(stats?.posted ?? 0).toLocaleString()} />
        <Tile
          label="With a reply"
          value={pct(share(stats?.withReply ?? 0, stats?.posted ?? 0))}
          sub={`${stats?.withReply ?? 0} of ${stats?.posted ?? 0}`}
          hint="Share with a reply from someone other than the author"
        />
        <Tile
          label="First reply · median"
          value={formatSpan(stats?.medianFirstReplyDays ?? null)}
          sub="business days"
          hint="From posting to the first reply by someone other than the author"
        />
        {inView("answer") && (
          <Tile
            label="Q&A answered"
            value={pct(share(stats?.qaAnswered ?? 0, stats?.qa ?? 0))}
            sub={`${stats?.qaAnswered ?? 0} of ${stats?.qa ?? 0} · median ${formatSpan(stats?.medianAnswerDays ?? null)}`}
            hint="Share of questions with an accepted answer, and the median business days to it"
          />
        )}
        {inView("idea") && (
          <Tile
            label="Ideas linked to an issue"
            value={pct(share(stats?.ideasLinked ?? 0, stats?.ideas ?? 0))}
            sub={`${stats?.ideasLinked ?? 0} of ${stats?.ideas ?? 0} · ${stats?.ideasDone ?? 0} issue${stats?.ideasDone === 1 ? "" : "s"} done`}
            hint="Share of Ideas where a comment or reply links an issue, and how many of those issues were closed as done"
          />
        )}
      </section>

      <ChartCard title="Discussions posted per month" hint="Click a month to list the discussions posted in it." series={series} empty={empty}>
        <StackedMonthChart
          months={data.months.map((m) => ({ month: m.month, values: m.posted }))}
          series={series}
          selected={month}
          onSelect={selectMonth}
          ariaLabel="Discussions posted per month"
          noun="posted"
        />
      </ChartCard>

      <ChartCard
        title="Median time to first reply"
        hint="Business days from posting to the first reply by someone other than the author, for discussions posted that month."
        series={series}
        empty={empty}
      >
        <MedianLineChart
          months={data.months.map((m) => ({ month: m.month, ...m.firstReply }))}
          series={series}
          selected={month}
          onSelect={selectMonth}
          ariaLabel="Median business days to the first reply per month"
          unit="days"
        />
      </ChartCard>

      {month && (
        <section ref={listRef} className="bg-panel border border-border rounded scroll-mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3 pb-2">
            <h2 className="text-sm font-semibold">
              {picked.length} discussion{picked.length === 1 ? "" : "s"} posted in {monthLabel(month, true)}
              {group !== ALL ? <span className="font-normal text-muted"> · {groupLabel(config, group)}</span> : null}
            </h2>
            <button onClick={() => setMonth(null)} className="text-xs text-muted underline hover:text-fg">Close</button>
          </div>
          {picked.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted">None from this group that month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px] table-fixed">
                <thead className="text-muted text-xs border-y border-border">
                  <tr>
                    <th className="text-left font-normal px-3 py-2">Discussion</th>
                    <th className="text-left font-normal px-3 py-2 w-44">Author</th>
                    <th className="text-left font-normal px-3 py-2 w-48">Outcome</th>
                    <th className="text-right font-normal px-3 py-2 w-24">First reply</th>
                  </tr>
                </thead>
                <tbody>
                  {picked.map((d) => (
                    <tr
                      key={d.id}
                      tabIndex={0}
                      onClick={() => onOpenDiscussion(d.id)}
                      onKeyDown={(e) => e.key === "Enter" && onOpenDiscussion(d.id)}
                      className="border-b border-border last:border-b-0 align-top hover:bg-bg/60 cursor-pointer focus:outline-none focus-visible:bg-bg/60"
                    >
                      <td className="px-3 py-2 min-w-0">
                        <div className="truncate" title={d.title}>
                          <span className="text-muted font-mono text-xs mr-1.5">{config.repos.length > 1 ? d.repo.split("/")[1] : ""}#{d.number}</span>
                          {d.title}
                        </div>
                        <div className="text-xs text-muted">{d.category}</div>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <span className="flex items-center gap-1.5">
                          <Avatar login={d.author} size={16} />
                          <span className="font-mono truncate">@{d.author}</span>
                        </span>
                        {group === ALL && <span className="text-muted">{groupLabel(config, d.group)}</span>}
                      </td>
                      <td className="px-3 py-2"><OutcomePill outcome={d.outcome} /></td>
                      <td className="px-3 py-2 text-right font-mono text-xs">
                        {d.firstReplyAt ? new Date(d.firstReplyAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "none"}
                      </td>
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
                <th className="text-right font-normal px-3 py-2">Posted</th>
                <th className="text-right font-normal px-3 py-2">With a reply</th>
                <th className="text-right font-normal px-3 py-2">First reply · median</th>
                {inView("answer") && <th className="text-right font-normal px-3 py-2">Q&amp;A answered</th>}
                {inView("idea") && <th className="text-right font-normal px-3 py-2">Ideas linked</th>}
                {inView("idea") && <th className="text-right font-normal px-3 py-2">Linked issue done</th>}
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
                    <td className="px-3 py-2 text-right font-mono">{g?.posted ?? 0}</td>
                    <td className="px-3 py-2 text-right font-mono">{pct(share(g?.withReply ?? 0, g?.posted ?? 0))}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatSpan(g?.medianFirstReplyDays ?? null)}</td>
                    {inView("answer") && (
                      <td className="px-3 py-2 text-right font-mono">
                        {pct(share(g?.qaAnswered ?? 0, g?.qa ?? 0))} <span className="text-muted">({g?.qaAnswered ?? 0}/{g?.qa ?? 0})</span>
                      </td>
                    )}
                    {inView("idea") && (
                      <td className="px-3 py-2 text-right font-mono">
                        {pct(share(g?.ideasLinked ?? 0, g?.ideas ?? 0))} <span className="text-muted">({g?.ideasLinked ?? 0}/{g?.ideas ?? 0})</span>
                      </td>
                    )}
                    {inView("idea") && <td className="px-3 py-2 text-right font-mono">{g?.ideasDone ?? 0}</td>}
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
                      <th className="text-right font-normal px-3 py-2">{s.label} posted</th>
                      <th className="text-right font-normal px-3 py-2">{s.label} first reply (median)</th>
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
                        <td className="px-3 py-1.5 text-right font-mono">{m.posted[s.key] ?? 0}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatSpan(m.firstReply.median[s.key] ?? null)}</td>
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
export default DiscussionTrends;
