import { useEffect, useMemo } from "react";
import { subjectOn } from "../core/subjects";
import type { Outcome } from "../core/outcome";
import { STAGE_LABELS, targetsOf, type DerivedPr } from "../subjects/pulls/derive";
import { computeTrends } from "../subjects/pulls/insights";
import { StagePill, WaitChip } from "../subjects/pulls/views/parts";
import { issueTabs } from "../subjects/issues/derive";
import { Avatar, OutcomePill, formatHours } from "../ui/Parts";
import { ALL, countByGroup, inGroup, inRepo, useDesk, type View } from "./desk";
import { GroupBar } from "./GroupBar";
import { setQuery } from "./url";

const SLA_RANK = { breach: 0, warn: 1, ok: 2 } as const;
const urgency = (a: DerivedPr, b: DerivedPr) =>
  (a.sla ? SLA_RANK[a.sla] : 3) - (b.sla ? SLA_RANK[b.sla] : 3) || (b.waitingDays ?? 0) - (a.waitingDays ?? 0);

// The landing page: for the selected group, what's waiting on us in each
// subject, and how the project has responded lately. Every number opens the
// matching filtered view.
export default function Overview() {
  const desk = useDesk();
  const { config, group, repo, need, switchView, labelOf } = desk;
  const pullsOn = subjectOn(config, "pulls");
  useEffect(
    () => need([...(pullsOn ? (["history"] as const) : []), ...(config.issues ? (["issues"] as const) : []), ...(config.discussions ? (["discussions"] as const) : [])]),
    [need, pullsOn, config],
  );

  // Open view `v` with its own URL keys preset (each view reads them on mount).
  const go = (v: View, params: Record<string, string> = {}) => {
    for (const [k, val] of Object.entries(params)) setQuery(k, val);
    switchView(v);
  };

  const prs = useMemo(() => inGroup(inRepo(desk.prs, repo), group).filter((p) => p.stage !== "draft"), [desk.prs, repo, group]);
  const issues = useMemo(() => inGroup(inRepo(desk.issues, repo), group).filter((i) => i.open), [desk.issues, repo, group]);
  const discussions = useMemo(() => inGroup(inRepo(desk.discussions, repo), group).filter((d) => d.open), [desk.discussions, repo, group]);
  const counts = useMemo(() => {
    const c = countByGroup(inRepo(desk.prs, repo), (p) => p.stage !== "draft");
    for (const x of [...inRepo(desk.issues, repo), ...inRepo(desk.discussions, repo)]) {
      if (!x.open) continue;
      c[ALL]++;
      c[x.group] = (c[x.group] ?? 0) + 1;
    }
    return c;
  }, [desk.prs, desk.issues, desk.discussions, repo]);

  const onUs = prs.filter((p) => p.onUs).sort(urgency);
  const recent = useMemo(
    () => (desk.history ? computeTrends(desk.history, config, desk.now, "90d", repo || null).byGroup[group === ALL ? "all" : group] : null),
    [desk.history, config, desk.now, repo, group],
  );
  const targets = targetsOf(config);
  const who = group === ALL ? "everyone" : labelOf(group);

  return (
    <>
      <GroupBar counts={counts} />
      <p className="text-sm text-muted mb-4">
        What&apos;s open from {who}, and where it stands. Counts are open items; click one to see them.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {pullsOn && (
          <Card title="Pull requests" action={() => go("queue")} actionLabel="Open the queue">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
              <Stat label="Waiting on us" value={onUs.length} onClick={() => go("queue")} />
              <Stat
                label="Past target"
                value={prs.filter((p) => p.sla === "breach").length}
                warn
                hint={`First review ${targets.firstReview}d · re-review ${targets.reReview}d · merge ${targets.merge}d, in business days`}
                onClick={() => go("queue")}
              />
              <Stat
                label={STAGE_LABELS.approved_conflict}
                value={prs.filter((p) => p.stage === "approved_conflict").length}
                warn
                onClick={() => go("queue", { stage: "approved_conflict" })}
              />
              <Stat label="Waiting on author" value={prs.filter((p) => !p.onUs).length} onClick={() => go("queue")} />
            </div>
            {onUs.length > 0 && (
              <ul className="divide-y divide-border border-t border-border">
                {onUs.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => desk.open({ kind: "pr", id: p.id })}
                      className="w-full text-left py-2 flex items-center gap-2 hover:bg-bg text-sm"
                    >
                      <Avatar login={p.author} />
                      <span className="truncate flex-1">
                        <span className="text-muted font-mono mr-1">#{p.number}</span>
                        {p.title}
                      </span>
                      <StagePill stage={p.stage} />
                      <WaitChip pr={p} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted mt-3">
              Last 90 days:{" "}
              {recent
                ? `${recent.merged} merged · first response median ${formatHours(recent.medianFirstResponseH)} · ${
                    recent.withinTarget == null ? "—" : `${Math.round(recent.withinTarget * 100)}%`
                  } within ${targets.firstReview}d`
                : desk.historyError ?? "loading…"}
            </p>
          </Card>
        )}

        {config.issues && (
          <Card title="Issues" action={() => go("issues")} actionLabel="Open issues">
            {!desk.issuesLoaded ? (
              <p className="text-sm text-muted">{desk.issueError ?? "Loading…"}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {issueTabs(config.issues).map((t) => {
                    const mine = issues.filter((i) => i.tab === t.key);
                    return (
                      <Row
                        key={t.key}
                        label={t.label}
                        open={mine.length}
                        onOpen={() => go("issues", { kind: t.key })}
                        attention={attention(mine.map((i) => i.outcome))}
                        onOutcome={(o) => go("issues", { kind: t.key, outcome: o })}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        )}

        {config.discussions && (
          <Card title="Discussions" action={() => go("discussions")} actionLabel="Open discussions">
            {!desk.discussionsLoaded ? (
              <p className="text-sm text-muted">{desk.discussionError ?? "Loading…"}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {Object.keys(config.discussions.categories).map((c) => {
                    const mine = discussions.filter((d) => d.category === c);
                    return (
                      <Row
                        key={c}
                        label={c}
                        open={mine.length}
                        onOpen={() => go("discussions", { category: c })}
                        attention={attention(mine.map((d) => d.outcome))}
                        onOutcome={(o) => go("discussions", { category: c, outcome: o })}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        )}
      </div>
      <p className="text-xs text-muted mt-4">
        See <button className="underline hover:text-fg" onClick={() => go("about")}>About</button> for what each status means,
        and <button className="underline hover:text-fg" onClick={() => go("insights")}>Insights</button> for trends.
      </p>
    </>
  );
}

// Outcomes that ask for attention (warn or danger tone), with counts.
function attention(outcomes: Outcome[]): { outcome: Outcome; n: number }[] {
  const m = new Map<string, { outcome: Outcome; n: number }>();
  for (const o of outcomes) {
    if (o.tone !== "warn" && o.tone !== "danger") continue;
    const e = m.get(o.key);
    if (e) e.n++;
    else m.set(o.key, { outcome: o, n: 1 });
  }
  return [...m.values()];
}

function Card({ title, action, actionLabel, children }: { title: string; action: () => void; actionLabel: string; children: React.ReactNode }) {
  return (
    <section className="bg-panel border border-border rounded p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button onClick={action} className="text-xs text-muted hover:text-fg underline">
          {actionLabel}
        </button>
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, warn, hint, onClick }: { label: string; value: number; warn?: boolean; hint?: string; onClick: () => void }) {
  const hot = warn && value > 0;
  return (
    <button
      onClick={onClick}
      title={hint}
      className={`text-left rounded border px-3 py-2 hover:border-muted ${
        hot ? "border-danger-border bg-danger-bg text-danger-fg" : "border-border bg-bg"
      }`}
    >
      <div className={`text-[11px] ${hot ? "" : "text-muted"}`}>{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </button>
  );
}

function Row({
  label,
  open,
  onOpen,
  attention,
  onOutcome,
}: {
  label: string;
  open: number;
  onOpen: () => void;
  attention: { outcome: Outcome; n: number }[];
  onOutcome: (key: string) => void;
}) {
  return (
    <tr className="border-t border-border first:border-t-0">
      <td className="py-2 pr-2">
        <button onClick={onOpen} className="hover:underline text-left">
          {label}
        </button>
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">
        <button onClick={onOpen} className="hover:underline" title="Open">
          {open} <span className="text-xs text-muted">open</span>
        </button>
      </td>
      <td className="py-2">
        <div className="flex flex-wrap gap-1 justify-end">
          {attention.map(({ outcome, n }) => (
            <button key={outcome.key} onClick={() => onOutcome(outcome.key)} className="inline-flex items-center gap-1 hover:opacity-80">
              <OutcomePill outcome={outcome} />
              <span className="text-xs tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
}

