import { useMemo } from "react";
import { businessDaysBetween } from "../lib/derive";
import type { PrDeskConfig } from "../lib/config";
import { KIND_TABS, median, outcomeOrder, type IssueItem, type KindTab, type Outcome } from "../lib/issues";
import type { IssueBoard } from "../lib/snapshot";
import { Avatar, Pager, Pill, formatSpan } from "./Parts";

export type IssueSort = "oldest" | "newest" | "idle" | "closed";
export const ISSUE_SORTS: { key: IssueSort; label: string }[] = [
  { key: "oldest", label: "Oldest first" },
  { key: "newest", label: "Newest first" },
  { key: "idle", label: "Least recently updated" },
  { key: "closed", label: "Recently closed" },
];
export const PAGE_SIZE = 25;
const WINDOW_MS = 90 * 86_400_000;

// No counts here: the group tabs below already count the selected kind per
// group, and a count on a kind tab read as a total when it was per group.
export function IssueKindTabs({ tab, onTab }: { tab: KindTab; onTab: (t: KindTab) => void }) {
  return (
    <nav className="flex flex-wrap gap-1 border-b border-border mb-3" aria-label="Issue kind">
      {KIND_TABS.map((k) => (
        <button
          key={k.key}
          onClick={() => onTab(k.key)}
          aria-pressed={tab === k.key}
          className={`px-3 py-2 text-sm -mb-px border-b-2 ${
            tab === k.key ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"
          }`}
        >
          {k.label}
        </button>
      ))}
    </nav>
  );
}

export function Issues({
  items,
  board,
  config,
  tab,
  outcome,
  onOutcome,
  sort,
  onSort,
  page,
  onPage,
  search,
  onSearch,
  now,
  loading,
  error,
  groupLabel,
  showGroup,
  showRepo,
  onOpen,
}: {
  // Already narrowed to the group, repo and kind tab.
  items: IssueItem[];
  board: IssueBoard | null;
  config: PrDeskConfig;
  tab: KindTab;
  outcome: string | null;
  onOutcome: (o: string | null) => void;
  sort: IssueSort;
  onSort: (s: IssueSort) => void;
  page: number;
  onPage: (p: number) => void;
  search: string;
  onSearch: (s: string) => void;
  now: number;
  loading: boolean;
  error: string | null;
  groupLabel: (key: string) => string;
  showGroup: boolean;
  showRepo: boolean;
  onOpen: (i: IssueItem) => void;
}) {
  const open = useMemo(() => items.filter((i) => i.open), [items]);

  const chips = useMemo(() => {
    const counts = new Map<string, { o: Outcome; n: number }>();
    for (const i of items) {
      const c = counts.get(i.outcome.key);
      if (c) c.n++;
      else counts.set(i.outcome.key, { o: i.outcome, n: 1 });
    }
    const order = outcomeOrder(tab, board);
    const keys = [...order.filter((k) => counts.has(k)), ...[...counts.keys()].filter((k) => !order.includes(k))];
    return keys.map((k) => counts.get(k)!);
  }, [items, tab, board]);

  const tiles = useMemo(() => tilesFor(tab, items, open, board, config, now), [tab, items, open, board, config, now]);

  const list = useMemo(() => {
    const text = search.trim().toLowerCase();
    const rows = items.filter((i) => {
      if (outcome ? i.outcome.key !== outcome : !i.open) return false;
      if (text) {
        const hay = `#${i.number} ${i.title} ${i.author} ${i.labels.map((l) => l.name).join(" ")}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
    const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);
    const cmp: Record<IssueSort, (a: IssueItem, b: IssueItem) => number> = {
      oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
      newest: (a, b) => t(b.createdAt) - t(a.createdAt),
      idle: (a, b) => t(a.updatedAt ?? a.closedAt) - t(b.updatedAt ?? b.closedAt),
      closed: (a, b) => t(b.closedAt) - t(a.closedAt) || t(a.createdAt) - t(b.createdAt),
    };
    return rows.sort(cmp[sort]);
  }, [items, outcome, search, sort]);

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const from = (current - 1) * PAGE_SIZE;
  const slice = list.slice(from, from + PAGE_SIZE);
  const goTo = (p: number) => {
    onPage(p);
    document.getElementById("issue-list")?.scrollIntoView({ block: "start" });
  };

  if (error && !board) {
    return <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">Couldn&apos;t load issues: {error}</div>;
  }
  if (loading && !board) {
    return <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">Loading issues…</div>;
  }

  const unreadable = board?.projects.filter((p) => !p.ok) ?? [];

  return (
    <div>
      {unreadable.length > 0 && (
        <div className="mb-4 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
          The sync couldn&apos;t read the {unreadable.map((p) => `${p.role} project (#${p.number})`).join(" and ")}, so
          roadmap and triage status are unknown. Give the workflow a <code>PR_DESK_TOKEN</code> that can read organization
          projects.
        </div>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        {tiles.map((t) => (
          <div key={t.label} title={t.hint} className="rounded border px-3 py-2.5 bg-panel border-border">
            <div className="text-xs text-muted">{t.label}</div>
            <div className="text-2xl font-semibold mt-0.5">{t.value}</div>
            {t.sub && <div className="text-xs mt-0.5 text-muted">{t.sub}</div>}
          </div>
        ))}
      </section>

      <section className="flex flex-wrap items-center gap-1.5 mb-3" aria-label="Outcome">
        <Chip on={outcome === null} onClick={() => onOutcome(null)}>
          All open <span className="text-muted">{open.length}</span>
        </Chip>
        {chips.map(({ o, n }) => (
          <Chip key={o.key} on={outcome === o.key} onClick={() => onOutcome(outcome === o.key ? null : o.key)}>
            {o.label} <span className="text-muted">{n}</span>
          </Chip>
        ))}
      </section>

      <section id="issue-list" className="flex flex-wrap items-center gap-2 mb-2 text-sm scroll-mt-4">
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Filter by #, title, author, label"
          aria-label="Filter issues"
          className="px-2.5 py-1.5 rounded border border-border bg-panel w-64 max-w-full"
        />
        <span className="text-xs text-muted">
          {list.length ? `${from + 1}–${from + slice.length} of ${list.length}` : "No issues match"}
        </span>
        <label className="ml-auto flex items-center gap-1.5 text-muted">
          Sort
          <select
            value={sort}
            onChange={(e) => onSort(e.target.value as IssueSort)}
            className="px-2 py-1.5 rounded border border-border bg-panel text-fg"
          >
            {ISSUE_SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </label>
      </section>

      {slice.length === 0 ? (
        <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">No issues match these filters.</div>
      ) : (
        <div className="bg-panel border border-border rounded overflow-x-auto">
          <table className="w-full text-sm min-w-[640px] table-fixed">
            <thead className="text-muted text-xs border-b border-border">
              <tr>
                <th className="text-left font-normal px-3 py-2">Issue</th>
                <th className="text-left font-normal px-3 py-2 w-44">Outcome</th>
                <th className="text-left font-normal px-3 py-2 w-20" title="Business days open, or open before it closed">Age</th>
                <th className="text-left font-normal px-3 py-2 w-28">Last update</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((i) => (
                <tr key={i.id} onClick={() => onOpen(i)} className="border-b border-border last:border-b-0 hover:bg-bg/60 cursor-pointer align-top">
                  <td className="px-3 py-2.5 min-w-0">
                    <div className="truncate" title={i.title}>
                      <span className="text-muted font-mono text-xs mr-1.5">{showRepo ? i.repo.split("/")[1] : ""}#{i.number}</span>
                      {i.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <Avatar login={i.author} size={16} />
                      <span className="font-mono">@{i.author}</span>
                      {showGroup && <span>· {groupLabel(i.group)}</span>}
                      <IssueBadges issue={i} />
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <OutcomePill outcome={i.outcome} />
                    {i.reason && <div className="text-xs text-muted mt-1">{i.reason}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <span title={`${i.ageDays.toFixed(1)} business days`}>{formatSpan(i.ageDays)}</span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">
                    {i.open
                      ? i.idleDays != null
                        ? `${formatSpan(i.idleDays)} ago`
                        : "—"
                      : `closed ${new Date(i.closedAt!).toLocaleDateString()}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">{PAGE_SIZE} per page</span>
        <Pager page={current} pages={pages} onPage={goTo} />
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`px-2.5 py-1 rounded-full border text-xs ${on ? "bg-bg border-muted text-fg font-medium" : "border-border text-fg hover:border-muted"}`}
    >
      {children}
    </button>
  );
}

export function OutcomePill({ outcome }: { outcome: Outcome }) {
  return <Pill tone={outcome.tone}>{outcome.label}</Pill>;
}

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

type Tile = { label: string; value: string; sub?: string; hint?: string };

function tilesFor(
  tab: KindTab,
  items: IssueItem[],
  open: IssueItem[],
  board: IssueBoard | null,
  config: PrDeskConfig,
  now: number,
): Tile[] {
  const since = now - WINDOW_MS;
  const count = (f: (i: IssueItem) => boolean) => String(open.filter(f).length);
  const openTile: Tile = { label: "Open", value: String(open.length) };
  const closeTile = (): Tile => {
    const closed = items.filter((i) => i.outcome.key === "closed_done" && Date.parse(i.closedAt!) >= since);
    const m = median(closed.map((i) => i.ageDays));
    return {
      label: "Median time to close · 90 d",
      value: m == null ? "—" : `${formatSpan(m)}`,
      sub: `${closed.length} closed as done · business days`,
      hint: "From opening to closing as completed, for issues closed in the last 90 days",
    };
  };
  if (tab === "bug") {
    const first = board?.projects.find((p) => p.role === "triage")?.statusOptions[0];
    return [
      openTile,
      closeTile(),
      {
        label: "Awaiting triage",
        value: count((i) => i.outcome.key === "untriaged" || (!!first && i.outcome.key === `triage:${first}`)),
        sub: first ? `not on the triage board, or in “${first}”` : "not on the triage board",
      },
    ];
  }
  if (tab === "improvement") {
    return [openTile, closeTile(), { label: "Fix in review", value: count((i) => i.outcome.key === "fix_in_review"), sub: "an open PR closes it" }];
  }
  if (tab === "feature") {
    const roadmap = board?.projects.find((p) => p.role === "roadmap");
    const added = items.filter((i) => i.roadmapAddedAt && Date.parse(i.roadmapAddedAt) >= since);
    const m = median(added.map((i) => businessDaysBetween(Date.parse(i.createdAt), Date.parse(i.roadmapAddedAt!), config.businessDays)));
    return [
      openTile,
      {
        label: "Not on roadmap",
        value: roadmap?.ok ? count((i) => i.outcome.key === "not_on_roadmap") : "—",
        sub: roadmap?.title ? `open, not on ${roadmap.title}` : undefined,
      },
      {
        label: "Median time to roadmap · 90 d",
        value: !roadmap?.ok || m == null ? "—" : formatSpan(m),
        sub: roadmap?.ok ? `${added.length} added in 90 days · business days` : "roadmap project unreadable",
        hint: "From opening to being added to the roadmap project, for requests added in the last 90 days",
      },
    ];
  }
  return [
    openTile,
    { label: "Needs a type", value: count((i) => i.outcome.key === "needs_type"), sub: "no issue type or kind label" },
    { label: "Tasks", value: count((i) => i.kind === "task") },
  ];
}
