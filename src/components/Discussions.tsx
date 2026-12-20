import { useMemo } from "react";
import { businessDaysBetween } from "../lib/derive";
import type { PrDeskConfig } from "../lib/config";
import { OUTCOME_ORDER, type DiscussionItem } from "../lib/discussions";
import { median, type Outcome } from "../lib/issues";
import { ISSUE_SORTS, OutcomePill, PAGE_SIZE, type IssueSort } from "./Issues";
import { Avatar, Chip, Pager, Pill, formatRelative, formatSpan } from "./Parts";

const WINDOW_MS = 90 * 86_400_000;

// Same as the issue kind tabs: no counts, the group tabs below count.
export function CategoryTabs({
  categories,
  category,
  onCategory,
}: {
  categories: string[];
  category: string;
  onCategory: (c: string) => void;
}) {
  return (
    <nav className="flex flex-wrap gap-1 border-b border-border mb-3" aria-label="Discussion category">
      {categories.map((c) => (
        <button
          key={c}
          onClick={() => onCategory(c)}
          aria-pressed={category === c}
          className={`px-3 py-2 text-sm -mb-px border-b-2 ${
            category === c ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"
          }`}
        >
          {c}
        </button>
      ))}
    </nav>
  );
}

export function Discussions({
  items,
  config,
  category,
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
  // Already narrowed to the group, repo and category.
  items: DiscussionItem[];
  config: PrDeskConfig;
  category: string;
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
  onOpen: (d: DiscussionItem) => void;
}) {
  const mode = config.discussions?.categories[category] ?? "list";
  const open = useMemo(() => items.filter((d) => d.open), [items]);

  const chips = useMemo(() => {
    const counts = new Map<string, { o: Outcome; n: number }>();
    for (const d of items) {
      const c = counts.get(d.outcome.key);
      if (c) c.n++;
      else counts.set(d.outcome.key, { o: d.outcome, n: 1 });
    }
    return OUTCOME_ORDER[mode].filter((k) => counts.has(k)).map((k) => counts.get(k)!);
  }, [items, mode]);

  const tiles = useMemo(() => tilesFor(mode, items, open, config, now), [mode, items, open, config, now]);

  const list = useMemo(() => {
    const text = search.trim().toLowerCase();
    const rows = items.filter((d) => {
      if (outcome ? d.outcome.key !== outcome : !d.open) return false;
      if (text && !`#${d.number} ${d.title} ${d.author}`.toLowerCase().includes(text)) return false;
      return true;
    });
    const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);
    const cmp: Record<IssueSort, (a: DiscussionItem, b: DiscussionItem) => number> = {
      oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
      newest: (a, b) => t(b.createdAt) - t(a.createdAt),
      idle: (a, b) => t(a.lastReplyAt ?? a.createdAt) - t(b.lastReplyAt ?? b.createdAt),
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
    document.getElementById("discussion-list")?.scrollIntoView({ block: "start" });
  };

  if (error && loading) {
    return <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">Couldn&apos;t load discussions: {error}</div>;
  }
  if (loading) {
    return <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">Loading discussions…</div>;
  }

  return (
    <div>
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

      <section id="discussion-list" className="flex flex-wrap items-center gap-2 mb-2 text-sm scroll-mt-4">
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Filter by #, title, author"
          aria-label="Filter discussions"
          className="px-2.5 py-1.5 rounded border border-border bg-panel w-64 max-w-full"
        />
        <span className="text-xs text-muted">
          {list.length ? `${from + 1}–${from + slice.length} of ${list.length}` : "No discussions match"}
        </span>
        <label className="ml-auto flex items-center gap-1.5 text-muted">
          Sort
          <select value={sort} onChange={(e) => onSort(e.target.value as IssueSort)} className="px-2 py-1.5 rounded border border-border bg-panel text-fg">
            {ISSUE_SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.key === "idle" ? "Least recent reply" : s.label}</option>
            ))}
          </select>
        </label>
      </section>

      {slice.length === 0 ? (
        <div className="bg-panel border border-border rounded p-8 text-center text-sm text-muted">No discussions match these filters.</div>
      ) : (
        <div className="bg-panel border border-border rounded overflow-x-auto">
          <table className="w-full text-sm min-w-[640px] table-fixed">
            <thead className="text-muted text-xs border-b border-border">
              <tr>
                <th className="text-left font-normal px-3 py-2">Discussion</th>
                <th className="text-left font-normal px-3 py-2 w-52">Outcome</th>
                <th className="text-left font-normal px-3 py-2 w-20" title="Business days open, or open before it closed">Age</th>
                <th className="text-left font-normal px-3 py-2 w-28">Last reply</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((d) => (
                <tr key={d.id} onClick={() => onOpen(d)} className="border-b border-border last:border-b-0 hover:bg-bg/60 cursor-pointer align-top">
                  <td className="px-3 py-2.5 min-w-0">
                    <div className="truncate" title={d.title}>
                      <span className="text-muted font-mono text-xs mr-1.5">{showRepo ? d.repo.split("/")[1] : ""}#{d.number}</span>
                      {d.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <Avatar login={d.author} size={16} />
                      <span className="font-mono">@{d.author}</span>
                      {showGroup && <span>· {groupLabel(d.group)}</span>}
                      <span>· {d.replyCount} repl{d.replyCount === 1 ? "y" : "ies"}</span>
                      {d.upvotes > 0 && <Pill tone="neutral" title="Upvotes">+{d.upvotes}</Pill>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <OutcomePill outcome={d.outcome} />
                    <OutcomeDetail d={d} />
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <span title={`${d.ageDays.toFixed(1)} business days`}>{formatSpan(d.ageDays)}</span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">{d.lastReplyAt ? formatRelative(d.lastReplyAt) : "none"}</td>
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

// One line under the outcome: the linked issue's own outcome, the time to an
// answer, or why it was closed.
function OutcomeDetail({ d }: { d: DiscussionItem }) {
  let text: string | null = null;
  if (d.outcome.key === "linked" && d.linked.length) {
    text = d.linked.map((i) => `#${i.number} · ${i.outcome.label}`).join(", ");
  } else if (d.outcome.key === "linked") {
    text = d.otherRefs.map((n) => `#${n}`).join(", ");
  } else if (d.answerDays != null) {
    text = `in ${formatSpan(d.answerDays)} (business days)`;
  } else if (!d.open && d.reason) {
    text = d.reason;
  }
  return text ? <div className="text-xs text-muted mt-1 truncate" title={text}>{text}</div> : null;
}

type Tile = { label: string; value: string; sub?: string; hint?: string };

function tilesFor(
  mode: DiscussionItem["mode"],
  items: DiscussionItem[],
  open: DiscussionItem[],
  config: PrDeskConfig,
  now: number,
): Tile[] {
  const since = now - WINDOW_MS;
  const bd = (from: string, to: string) => businessDaysBetween(Date.parse(from), Date.parse(to), config.businessDays);
  const openTile: Tile = { label: "Open", value: String(open.length) };
  if (mode === "answer") {
    const answered = items.filter((d) => d.answeredAt && Date.parse(d.answeredAt) >= since);
    const m = median(answered.map((d) => d.answerDays!));
    return [
      openTile,
      { label: "Unanswered", value: String(open.filter((d) => !d.answeredAt).length), sub: "open, no accepted answer" },
      {
        label: "Median time to answer · 90 d",
        value: m == null ? "—" : formatSpan(m),
        sub: `${answered.length} answered in 90 days · business days`,
        hint: "From posting to the accepted answer, for answers marked in the last 90 days",
      },
    ];
  }
  if (mode === "idea") {
    const linked = items.filter((d) => d.outcome.key === "linked");
    const done = linked.filter((d) => d.linked.some((i) => i.outcome.key === "closed_done")).length;
    return [
      openTile,
      { label: "No issue yet", value: String(open.filter((d) => d.outcome.key === "no_issue").length), sub: "open, no comment links an issue" },
      { label: "Linked to an issue", value: String(linked.length), sub: `${done} with a linked issue closed as done` },
    ];
  }
  const recent = items.filter((d) => Date.parse(d.createdAt) >= since && d.firstReplyAt);
  const m = median(recent.map((d) => bd(d.createdAt, d.firstReplyAt!)));
  return [
    openTile,
    { label: "No replies", value: String(open.filter((d) => d.replyCount === 0).length), sub: "open, nobody but the author replied" },
    {
      label: "Median time to first reply · 90 d",
      value: m == null ? "—" : formatSpan(m),
      sub: `${recent.length} posted in 90 days with a reply`,
      hint: "From posting to the first reply by someone other than the author, for discussions posted in the last 90 days",
    },
  ];
}
