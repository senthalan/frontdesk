import { useEffect, useMemo, useState } from "react";
import { ALL, countByGroup, inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar } from "../../../app/GroupBar";
import { useUrlState } from "../../../app/url";
import { TONE_CLASSES, formatHours, formatSpan } from "../../../ui/Parts";
import { STAGE_HINTS, STAGE_LABELS, STAGE_ORDER, targetsOf, type DerivedPr, type Stage } from "../derive";
import { computeTrends } from "../insights";
import { STAGE_TONE, reviewSide } from "./parts";
import { Queue, type QueueSection } from "./Queue";

const SLA_RANK = { breach: 0, warn: 1, ok: 2 } as const;

// Most urgent first: past-target before near-target, then longest wait.
function byUrgency(a: DerivedPr, b: DerivedPr): number {
  const ra = a.sla ? SLA_RANK[a.sla] : 3;
  const rb = b.sla ? SLA_RANK[b.sla] : 3;
  if (ra !== rb) return ra - rb;
  return (b.waitingDays ?? 0) - (a.waitingDays ?? 0);
}

// The PR queue: headline numbers, stage tiles, filters, then the sections
// (approved with conflicts pinned first, then on us, then on the author).
export default function PullsView() {
  const { config, prs, group, repo, need, history, now, labelOf, multiRepo, open, switchView } = useDesk();
  // The first-response tile reads the merged history.
  useEffect(() => need(["history"]), [need]);
  const [stageS, setStageS] = useUrlState("stage", "", { valid: (v) => (STAGE_ORDER as string[]).includes(v) });
  const stage = (stageS || null) as Stage | null;
  const setStage = (s: Stage | null) => setStageS(s ?? "");
  // Remembered, so ?reviewer=<login> works as a personal queue.
  const [reviewer, setReviewer] = useUrlState("reviewer", "", { pref: "desk.reviewer" });
  const [showDrafts, setShowDrafts] = useState(false);
  const [search, setSearch] = useState("");

  const targets = targetsOf(config);
  const inScope = useMemo(() => inGroup(inRepo(prs, repo), group), [prs, repo, group]);
  const counts = useMemo(() => countByGroup(inRepo(prs, repo), (p) => p.stage !== "draft"), [prs, repo]);

  const recent = useMemo(() => (history ? computeTrends(history, config, now, "90d", repo || null) : null), [history, config, now, repo]);
  const stats = recent?.byGroup[group === ALL ? "all" : group];

  const reviewerOptions = useMemo(() => {
    const s = new Set<string>();
    for (const p of inScope) for (const l of reviewSide(p)) s.add(l);
    if (reviewer) s.add(reviewer);
    return Array.from(s).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [inScope, reviewer]);

  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase();
    const rl = reviewer.toLowerCase();
    return inScope.filter((p) => {
      if (!showDrafts && p.stage === "draft") return false;
      // Reviewer filter includes pending requests, so "my queue" also finds
      // PRs I've been asked to look at but haven't yet.
      if (rl && !reviewSide(p).some((l) => l.toLowerCase() === rl)) return false;
      if (text) {
        const hay = `#${p.number} ${p.title} ${p.author} ${p.repo} ${p.labels.map((l) => l.name).join(" ")}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
  }, [inScope, showDrafts, reviewer, search]);

  const byStage = useMemo(() => {
    const m = new Map<Stage, DerivedPr[]>();
    for (const s of [...STAGE_ORDER, "draft" as Stage]) m.set(s, []);
    for (const p of filtered) m.get(p.stage)!.push(p);
    for (const list of m.values()) list.sort(byUrgency);
    return m;
  }, [filtered]);

  const kpis = useMemo(() => {
    const active = inScope.filter((p) => p.stage !== "draft");
    const onUs = active.filter((p) => p.onUs);
    return {
      onUs: onUs.length,
      breach: active.filter((p) => p.sla === "breach").length,
      approvedConflict: active.filter((p) => p.stage === "approved_conflict").length,
      oldest: onUs.reduce<number | null>((m, p) => Math.max(m ?? 0, p.waitingBusinessDays ?? 0), null),
    };
  }, [inScope]);

  const sections: QueueSection[] = useMemo(() => {
    if (stage) {
      return [{ key: stage, title: STAGE_LABELS[stage], hint: STAGE_HINTS[stage], tone: stage === "approved_conflict" ? "danger" : undefined, prs: byStage.get(stage) ?? [] }];
    }
    const active = filtered.filter((p) => p.stage !== "draft");
    return [
      {
        key: "approved_conflict",
        title: "Approved · conflicts",
        hint: "Approved work blocked only by conflicts. Rebase it ourselves where maintainers can edit",
        tone: "danger" as const,
        prs: byStage.get("approved_conflict") ?? [],
      },
      {
        key: "on_us",
        title: "Waiting on us",
        hint: "New, updated since the last review, or approved and ready to merge",
        prs: active.filter((p) => p.onUs && p.stage !== "approved_conflict").sort(byUrgency),
      },
      {
        key: "on_author",
        title: "Waiting on author",
        hint: "Changes requested or conflicts to resolve",
        prs: active.filter((p) => !p.onUs && p.stage !== "approved_conflict").sort(byUrgency),
      },
      ...(showDrafts ? [{ key: "draft", title: "Drafts", prs: byStage.get("draft") ?? [] }] : []),
    ];
  }, [stage, filtered, byStage, showDrafts]);

  return (
    <>
      <GroupBar counts={counts} />
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <Kpi label="Waiting on us" value={String(kpis.onUs)} />
        <Kpi
          label="Past target"
          value={String(kpis.breach)}
          tone={kpis.breach > 0 ? "danger" : undefined}
          hint={`First review ${targets.firstReview}d · re-review ${targets.reReview}d · merge ${targets.merge}d (business days)`}
        />
        <Kpi
          label="Approved · conflicts"
          value={String(kpis.approvedConflict)}
          tone={kpis.approvedConflict > 0 ? "danger" : undefined}
          onClick={() => setStage(stage === "approved_conflict" ? null : "approved_conflict")}
        />
        <Kpi label="Longest wait on us" value={formatSpan(kpis.oldest)} sub="business days" />
        <Kpi
          label="First response · 90d"
          value={stats?.p90FirstResponseH != null ? `p90 ${formatHours(stats.p90FirstResponseH)}` : "—"}
          sub={stats ? `median ${formatHours(stats.medianFirstResponseH)} · ${stats.merged} merged PRs` : history ? "no merged PRs" : "loading…"}
          hint="Time from opening to the first review or comment by someone other than the author, for PRs merged in the last 90 days. See Insights for more."
          onClick={() => switchView("insights")}
        />
      </section>

      <section className="grid grid-cols-3 lg:grid-cols-6 gap-2 mb-4" aria-label="Stages">
        {STAGE_ORDER.map((s) => {
          const n = byStage.get(s)?.length ?? 0;
          const selected = stage === s;
          const urgent = s === "approved_conflict" && n > 0;
          return (
            <button
              key={s}
              onClick={() => setStage(selected ? null : s)}
              aria-pressed={selected}
              title={STAGE_HINTS[s]}
              className={`text-left rounded border px-3 py-2 transition-colors ${
                selected ? `${TONE_CLASSES[STAGE_TONE[s]]} ring-1 ring-current` : urgent ? TONE_CLASSES.danger : "bg-panel border-border hover:border-muted"
              }`}
            >
              <div className={`text-[11px] truncate ${selected || urgent ? "" : "text-muted"}`}>{STAGE_LABELS[s]}</div>
              <div className="text-xl font-semibold">{n}</div>
            </button>
          );
        })}
      </section>

      <section className="flex flex-wrap items-center gap-2 mb-4 text-sm">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by #, title, author, label"
          aria-label="Filter"
          className="px-2.5 py-1.5 rounded border border-border bg-panel w-64 max-w-full"
        />
        <label className="flex items-center gap-1.5 text-muted">
          Reviewer
          <select
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            className="px-2 py-1.5 rounded border border-border bg-panel text-fg max-w-[180px]"
          >
            <option value="">Anyone</option>
            {reviewerOptions.map((l) => (
              <option key={l} value={l}>@{l}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-muted cursor-pointer">
          <input type="checkbox" checked={showDrafts} onChange={(e) => setShowDrafts(e.target.checked)} />
          Drafts ({inScope.filter((p) => p.stage === "draft").length})
        </label>
        {stage && (
          <button onClick={() => setStage(null)} className="text-xs text-muted hover:text-fg underline">
            Clear stage filter
          </button>
        )}
      </section>

      <Queue sections={sections} groupLabel={labelOf} showGroup={group === ALL} showRepo={multiRepo} onOpen={(p) => open({ kind: "pr", id: p.id })} />
    </>
  );
}

function Kpi({
  label,
  value,
  sub,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  hint?: string;
  tone?: "danger";
  onClick?: () => void;
}) {
  const cls = `text-left rounded border px-3 py-2.5 ${tone === "danger" ? TONE_CLASSES.danger : "bg-panel border-border"} ${
    onClick ? "hover:border-muted cursor-pointer" : ""
  }`;
  const body = (
    <>
      <div className={`text-xs ${tone ? "" : "text-muted"}`}>{label}</div>
      <div className="text-2xl font-semibold mt-0.5">{value}</div>
      {sub && <div className={`text-xs mt-0.5 ${tone ? "" : "text-muted"}`}>{sub}</div>}
    </>
  );
  return onClick ? (
    <button onClick={onClick} title={hint} className={cls}>{body}</button>
  ) : (
    <div title={hint} className={cls}>{body}</div>
  );
}
