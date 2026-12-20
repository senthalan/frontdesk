import { useEffect, useMemo } from "react";
import { subjectOn } from "../core/subjects";
import type { Outcome } from "../core/outcome";
import { STAGE_LABELS, targetsOf, type DerivedPr } from "../subjects/pulls/derive";
import { StagePill, WaitChip } from "../subjects/pulls/views/parts";
import { issueTabs } from "../subjects/issues/derive";
import type { OpenSummary } from "../subjects/overview-file";
import { Avatar, OutcomePill, formatHours } from "../ui/Parts";
import { Spark } from "../ui/Spark";
import { ALL, countByGroup, inGroup, inRepo, useDesk, type View } from "./desk";
import { GroupBar } from "./GroupBar";
import { setQuery } from "./url";

const SLA_RANK = { breach: 0, warn: 1, ok: 2 } as const;
const urgency = (a: DerivedPr, b: DerivedPr) =>
  (a.sla ? SLA_RANK[a.sla] : 3) - (b.sla ? SLA_RANK[b.sla] : 3) || (b.waitingDays ?? 0) - (a.waitingDays ?? 0);

// The landing page: for the selected group, what's waiting on us in each
// subject, and how the project has responded lately. Every number opens the
// matching filtered view. Open PRs are derived live from the board (waits
// tick); everything else comes precomputed from overview.json, so landing
// here doesn't download the histories or the issue and discussion boards.
export default function Overview() {
  const desk = useDesk();
  const { config, group, repo, need, switchView, labelOf } = desk;
  const pullsOn = subjectOn(config, "pulls");
  useEffect(() => need(["overview"]), [need]);
  const ov = desk.overview;
  const scopeOf = (g: string) => ov?.scopes[repo]?.[g] ?? null;
  const scope = scopeOf(group);

  // Open view `v` with its own URL keys preset (each view reads them on mount).
  const go = (v: View, params: Record<string, string> = {}) => {
    for (const [k, val] of Object.entries(params)) setQuery(k, val);
    switchView(v);
  };

  const prs = useMemo(() => inGroup(inRepo(desk.prs, repo), group).filter((p) => p.stage !== "draft"), [desk.prs, repo, group]);
  // Open items per group tab: live PRs plus the precomputed open issues and
  // discussions.
  const counts = useMemo(() => {
    const c = countByGroup(inRepo(desk.prs, repo), (p) => p.stage !== "draft");
    const open = (xs: Record<string, OpenSummary> | undefined) => Object.values(xs ?? {}).reduce((n, x) => n + x.open, 0);
    for (const [g, s] of Object.entries(ov?.scopes[repo] ?? {})) c[g] = (c[g] ?? 0) + open(s.issues?.tabs) + open(s.discussions?.categories);
    return c;
  }, [desk.prs, ov, repo]);

  const onUs = prs.filter((p) => p.onUs).sort(urgency);
  const recent = scope?.pulls?.recent ?? null;
  const spark = (values: number[] | undefined, noun: string) =>
    ov && values ? <Spark config={config} group={group} months={ov.months} values={values} noun={noun} /> : null;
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
          <Card title="Pull requests" action={() => go("queue")} actionLabel="Open the queue" spark={spark(scope?.pulls?.merged, "Merged")}>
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
                : desk.overviewError ?? "loading…"}
            </p>
          </Card>
        )}

        {config.issues && (
          <Card title="Issues" action={() => go("issues")} actionLabel="Open issues" spark={spark(scope?.issues?.opened, "Opened")}>
            {!scope?.issues ? (
              <p className="text-sm text-muted">{desk.overviewError ?? "Loading…"}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {issueTabs(config.issues).map((t) => {
                    const s = scope.issues!.tabs[t.key];
                    return (
                      <Row
                        key={t.key}
                        label={t.label}
                        open={s?.open ?? 0}
                        onOpen={() => go("issues", { kind: t.key })}
                        attention={s?.attention ?? []}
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
          <Card title="Discussions" action={() => go("discussions")} actionLabel="Open discussions" spark={spark(scope?.discussions?.posted, "Posted")}>
            {!scope?.discussions ? (
              <p className="text-sm text-muted">{desk.overviewError ?? "Loading…"}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {Object.keys(config.discussions.categories).map((c) => {
                    const s = scope.discussions!.categories[c];
                    return (
                      <Row
                        key={c}
                        label={c}
                        open={s?.open ?? 0}
                        onOpen={() => go("discussions", { category: c })}
                        attention={s?.attention ?? []}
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

function Card({
  title,
  action,
  actionLabel,
  spark,
  children,
}: {
  title: string;
  action: () => void;
  actionLabel: string;
  spark?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-panel border border-border rounded p-4">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex items-center gap-3">
          {spark}
          <button onClick={action} className="text-xs text-muted hover:text-fg underline">
            {actionLabel}
          </button>
        </div>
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

