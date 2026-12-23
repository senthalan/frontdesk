import { useEffect, useMemo } from "react";
import { ALL, inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar } from "../../../app/GroupBar";
import { PanelLink } from "../../../app/links";
import { readQuery, setQuery, useUrlState } from "../../../app/url";
import { EmptyList, FIELD, FilterBar, ListRow, ListSection, PageTitle, SearchField } from "../../../ui/FilterBar";
import { Avatar, formatSpan } from "../../../ui/Parts";
import { issueTabs, type IssueItem } from "../derive";
import { ISSUE_FILTERS, RECENT_DAYS, filterIssues, issueBucket, issueNeed, outcomeFilter, sortReason, type IssueFilter, type SortReason } from "../sorting";
import { IssueBadges } from "./parts";

const SORTS = [
  { key: "oldest", label: "Oldest first" },
  { key: "newest", label: "Newest first" },
  { key: "idle", label: "Quiet the longest" },
];
// The "No type" choice; a real tab's key is a slug, so it can't clash.
const NO_TYPE = "-";
const unclassified = (i: IssueItem) => i.kind === "unclassified";

const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);
const COMPARE: Record<string, (a: IssueItem, b: IssueItem) => number> = {
  oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
  newest: (a, b) => t(b.createdAt) - t(a.createdAt),
  idle: (a, b) => t(a.updatedAt) - t(b.updatedAt),
};

// "26 need a type, 10 need triage and 1 needs a roadmap decision."
function reasonsText(n: Record<SortReason, number>): string {
  const need = (k: SortReason, what: string) => (n[k] ? [`${n[k]} ${n[k] === 1 ? "needs" : "need"} ${what}`] : []);
  const parts = [
    ...need("type", "a type"),
    ...need("triage", "triage"),
    ...need("roadmap", "a roadmap decision"),
    ...(n.rejected ? [`${n.rejected} ${n.rejected === 1 ? "was" : "were"} rejected but ${n.rejected === 1 ? "is" : "are"} still open`] : []),
  ];
  if (!parts.length) return "";
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}. `;
}

// One list for every type, split by where issues stand: what still needs
// sorting, then what's planned or in review, then the rest.
export default function IssuesView() {
  const { config, group, repo, need, issues, issueBoard, issueError, now, labelOf, multiRepo } = useDesk();
  useEffect(() => need(["issues"]), [need]);
  const tabs = useMemo(() => issueTabs(config.issues!), [config]);
  const [kind, setKind] = useUrlState("kind", "", { valid: (v) => v === NO_TYPE || tabs.some((x) => x.key === v) });
  const [filterS, setFilter] = useUrlState("filter", outcomeFilter(readQuery("outcome")), { valid: (v) => ISSUE_FILTERS.some((f) => f.key === v) });
  const [sort, setSort] = useUrlState("sort", "oldest", { valid: (v) => v in COMPARE });
  const [search, setSearch] = useUrlState("q", "");
  const filter = filterS as IssueFilter;
  // Older links: ?kind=<last tab>&outcome=needs_type meant "no type".
  useEffect(() => {
    const old = readQuery("outcome");
    if (!old) return;
    if (old === "needs_type") setKind("");
    setQuery("outcome", null);
    setQuery("filter", filterS);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inRepoItems = useMemo(() => inRepo(issues, repo), [issues, repo]);
  const scoped = useMemo(() => inGroup(inRepoItems, group), [inRepoItems, group]);
  const found = useMemo(() => {
    const text = search.trim().toLowerCase().replace(/^@/, "");
    return scoped.filter((i) => {
      if (kind && (kind === NO_TYPE ? !unclassified(i) : i.tab !== kind || unclassified(i))) return false;
      return !text || `#${i.number} ${i.title} ${i.repo} ${i.author} ${i.labels.map((l) => l.name).join(" ")}`.toLowerCase().includes(text);
    });
  }, [scoped, kind, search]);

  const chips = useMemo(
    () =>
      ISSUE_FILTERS.map((f) => ({ ...f, count: filterIssues(found, f.key, issueBoard, config, now).length })).filter(
        (f) => f.count > 0 || f.key === "open" || f.key === filter,
      ),
    [found, issueBoard, config, now, filter],
  );
  const sections = useMemo(() => {
    const list = filterIssues(found, filter, issueBoard, config, now);
    if (filter === "closed") {
      list.sort((a, b) => t(b.closedAt) - t(a.closedAt));
      return list.length ? [{ key: "closed", title: `Closed in the last ${RECENT_DAYS} days`, items: list, shown: 25 }] : [];
    }
    list.sort(COMPARE[sort]);
    const of = (b: string) => list.filter((i) => issueBucket(i, issueBoard, config) === b);
    return [
      { key: "sort", title: "Needs sorting", items: of("sort"), shown: 10 },
      { key: "plan", title: "Planned or in review", items: of("plan"), shown: 10 },
      { key: "none", title: "Sorted, no plan yet", items: of("none"), shown: filter === "none" ? 25 : 0 },
    ].filter((s) => s.items.length > 0);
  }, [found, filter, sort, issueBoard, config, now]);
  const order = useMemo(() => sections.flatMap((s) => s.items.map((i) => i.id)), [sections]);

  if (!issueBoard) return <EmptyList>{issueError ? `Couldn’t load issues: ${issueError}` : "Loading issues…"}</EmptyList>;

  const open = scoped.filter((i) => i.open);
  const reasons: Record<SortReason, number> = { type: 0, triage: 0, roadmap: 0, rejected: 0 };
  for (const i of open) {
    const r = sortReason(i, issueBoard, config);
    if (r) reasons[r]++;
  }
  const toSort = Object.values(reasons).reduce((a, b) => a + b, 0);
  const since = now - RECENT_DAYS * 86_400_000;
  const opened = scoped.filter((i) => t(i.createdAt) >= since).length;
  const closed = scoped.filter((i) => t(i.closedAt) >= since).length;
  const scope = group === ALL || !config.groups.length ? "" : `${labelOf(group)} `;
  const issueWord = open.length === 1 ? "issue" : "issues";
  const countOf = (keep: (i: IssueItem) => boolean) => open.filter(keep).length;
  const unreadable = issueBoard.projects.filter((p) => !p.ok);

  return (
    <>
      <GroupBar />
      <PageTitle
        title={
          !open.length
            ? `No open ${scope}issues`
            : toSort
              ? `${toSort} of ${open.length} open ${scope}${issueWord} still ${toSort === 1 ? "needs" : "need"} sorting`
              : `All ${open.length} open ${scope}${issueWord} are sorted`
        }
      >
        {reasonsText(reasons)}In the last {RECENT_DAYS} days, {opened} {opened === 1 ? "was" : "were"} opened and {closed} closed.
      </PageTitle>

      {unreadable.length > 0 && (
        <div className="mb-5 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
          The sync couldn&apos;t read the {unreadable.map((p) => `${p.name} project (#${p.number})`).join(" and ")}, so
          project status is unknown. Give the workflow a <code>DESK_TOKEN</code> that can read organization projects.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className={FIELD}>
          <option value="">All types ({open.length})</option>
          {tabs.map((x) => (
            <option key={x.key} value={x.key}>{x.label} ({countOf((i) => i.tab === x.key && !unclassified(i))})</option>
          ))}
          <option value={NO_TYPE}>No type ({countOf(unclassified)})</option>
        </select>
        {filter !== "closed" && (
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className={FIELD}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        )}
        <SearchField value={search} onChange={setSearch} placeholder="Search issues or people" label="Search issues by number, title, author or label" />
      </div>
      <FilterBar label="Show" options={chips} value={filter} onChange={setFilter} />

      {sections.length === 0 && <EmptyList>{search || kind ? "No issues match." : "Nothing here right now."}</EmptyList>}
      {sections.map((s) => (
        <ListSection
          key={`${s.key} ${filter} ${kind} ${sort} ${group} ${repo} ${search}`}
          title={s.title}
          items={s.items}
          shown={s.shown}
          head={["Issue", "Where it stands", s.key === "closed" ? "Was open" : "Open for"]}
          row={(i) => {
            const { need: what, detail } = issueNeed(i, issueBoard, config);
            return (
              <ListRow
                key={i.id}
                main={
                  <>
                    <PanelLink row panel={{ kind: "issue", id: i.id }} list={order} className="font-medium [overflow-wrap:anywhere]">
                      {i.title}
                    </PanelLink>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
                      <Avatar login={i.author} size={16} />
                      <span>
                        {multiRepo && i.repo.split("/")[1]}#{i.number} by {i.author}
                        {group === ALL && ` · ${labelOf(i.group)}`} · {unclassified(i) ? "no type" : i.kindLabel}
                      </span>
                      <IssueBadges issue={i} />
                    </div>
                  </>
                }
                status={
                  <>
                    <span className="mr-1.5 md:mr-0">{what}</span>
                    <span className="md:block md:mt-1 text-xs text-muted">{detail}</span>
                  </>
                }
                time={
                  <>
                    <span className="font-semibold tabular-nums mr-1.5 md:mr-0">{formatSpan(i.ageDays)}</span>
                    <span className="md:block md:mt-1 text-xs text-muted">
                      {i.open ? (i.idleDays != null ? `last update ${formatSpan(i.idleDays)} ago` : "") : `closed ${new Date(i.closedAt!).toLocaleDateString()}`}
                    </span>
                  </>
                }
              />
            );
          }}
        />
      ))}
      <p className="text-xs text-muted">Ages and last updates are in business days. Issues have no response target.</p>
    </>
  );
}
