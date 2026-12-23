import { useEffect, useMemo } from "react";
import { ALL, inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar } from "../../../app/GroupBar";
import { PanelLink } from "../../../app/links";
import { readQuery, setQuery, useUrlState } from "../../../app/url";
import { EmptyList, FIELD, FilterBar, ListRow, ListSection, PageTitle, SearchField } from "../../../ui/FilterBar";
import { Avatar, Pill, formatSpan } from "../../../ui/Parts";
import type { DiscussionItem } from "../derive";
import { DISCUSSION_FILTERS, RECENT_DAYS, discussionNeed, filterDiscussions, needsFollowUp, outcomeFilter, quietDays, type DiscussionFilter } from "../followup";

const SORTS = [
  { key: "oldest", label: "Oldest first" },
  { key: "newest", label: "Newest first" },
  { key: "idle", label: "Quiet the longest" },
];
const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);
const COMPARE: Record<string, (a: DiscussionItem, b: DiscussionItem) => number> = {
  oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
  newest: (a, b) => t(b.createdAt) - t(a.createdAt),
  idle: (a, b) => t(a.lastReplyAt ?? a.createdAt) - t(b.lastReplyAt ?? b.createdAt),
};

// "4 have no replies and 1 idea has replies but no linked issue." Every
// discussion that needs a follow-up is in exactly one part, and the first is
// what the "No replies" filter shows.
function reasonsText(items: DiscussionItem[]): string {
  const follow = items.filter(needsFollowUp);
  const n = (key: string) => follow.filter((d) => d.replyCount > 0 && d.outcome.key === key).length;
  const has = (k: number) => (k === 1 ? "has" : "have");
  const [silent, questions, ideas] = [follow.filter((d) => d.replyCount === 0).length, n("unanswered"), n("no_issue")];
  const parts = [
    ...(silent ? [`${silent} ${has(silent)} no replies`] : []),
    ...(questions ? [`${questions} ${questions === 1 ? "question" : "questions"} ${has(questions)} replies but no accepted answer`] : []),
    ...(ideas ? [`${ideas} ${ideas === 1 ? "idea" : "ideas"} ${has(ideas)} replies but no linked issue`] : []),
  ];
  if (!parts.length) return "";
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}. `;
}

// One list for every category, laid out like Issues: what needs a follow-up,
// then the rest.
export default function DiscussionsView() {
  const { config, group, repo, need, discussions, discussionsLoaded, discussionError, now, labelOf, multiRepo } = useDesk();
  useEffect(() => need(["discussions"]), [need]);
  const categories = useMemo(() => Object.keys(config.discussions?.categories ?? {}), [config]);
  const [category, setCategory] = useUrlState("category", "", { valid: (v) => categories.includes(v) });
  const [filterS, setFilter] = useUrlState("filter", outcomeFilter(readQuery("outcome")), { valid: (v) => DISCUSSION_FILTERS.some((f) => f.key === v) });
  const [sort, setSort] = useUrlState("sort", "oldest", { valid: (v) => v in COMPARE });
  const [search, setSearch] = useUrlState("q", "");
  const filter = filterS as DiscussionFilter;
  // Older links: ?outcome=…&page=…
  useEffect(() => {
    if (readQuery("outcome")) setQuery("filter", filterS);
    setQuery("outcome", null);
    setQuery("page", null);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scoped = useMemo(() => inGroup(inRepo(discussions, repo), group), [discussions, repo, group]);
  const found = useMemo(() => {
    const text = search.trim().toLowerCase().replace(/^@/, "");
    return scoped.filter(
      (d) => (!category || d.category === category) && (!text || `#${d.number} ${d.title} ${d.repo} ${d.author} ${d.repliers.join(" ")}`.toLowerCase().includes(text)),
    );
  }, [scoped, category, search]);
  const chips = useMemo(
    () =>
      DISCUSSION_FILTERS.map((f) => ({ ...f, count: filterDiscussions(found, f.key, now).length })).filter(
        (f) => f.count > 0 || f.key === "open" || f.key === filter,
      ),
    [found, now, filter],
  );
  const sections = useMemo(() => {
    const list = filterDiscussions(found, filter, now);
    if (filter === "closed") {
      list.sort((a, b) => t(b.closedAt) - t(a.closedAt));
      return list.length ? [{ key: "closed", title: `Closed in the last ${RECENT_DAYS} days`, items: list, shown: 25 }] : [];
    }
    list.sort(COMPARE[sort]);
    return [
      { key: "followup", title: "Needs a follow-up", items: list.filter(needsFollowUp), shown: 10 },
      { key: "ok", title: "Replied, answered or linked", items: list.filter((d) => !needsFollowUp(d)), shown: 10 },
    ].filter((s) => s.items.length > 0);
  }, [found, filter, sort, now]);
  const order = useMemo(() => sections.flatMap((s) => s.items.map((d) => d.id)), [sections]);

  if (!discussionsLoaded) return <EmptyList>{discussionError ? `Couldn’t load discussions: ${discussionError}` : "Loading discussions…"}</EmptyList>;

  const open = scoped.filter((d) => d.open);
  const follow = open.filter(needsFollowUp).length;
  const recent = scoped.filter((d) => t(d.createdAt) >= now - RECENT_DAYS * 86_400_000);
  const replied = recent.filter((d) => d.firstReplyAt).length;
  const scope = group === ALL || !config.groups.length ? "" : `${labelOf(group)} `;
  const word = open.length === 1 ? "discussion" : "discussions";

  return (
    <>
      <GroupBar />
      <PageTitle
        title={
          !open.length
            ? `No open ${scope}discussions`
            : follow
              ? `${follow} of ${open.length} open ${scope}${word} ${follow === 1 ? "needs" : "need"} a follow-up`
              : `Every open ${scope}discussion has had a follow-up`
        }
      >
        {reasonsText(scoped)}In the last {RECENT_DAYS} days, {recent.length} {recent.length === 1 ? "was" : "were"} posted and {replied} got a reply.
      </PageTitle>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {categories.length > 1 && (
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className={FIELD}>
            <option value="">All categories ({open.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c} ({open.filter((d) => d.category === c).length})</option>
            ))}
          </select>
        )}
        {filter !== "closed" && (
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className={FIELD}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        )}
        <SearchField value={search} onChange={setSearch} placeholder="Search discussions" label="Search discussions by number, title, author or who replied" />
      </div>
      <FilterBar label="Show" options={chips} value={filter} onChange={setFilter} />

      {sections.length === 0 && <EmptyList>{search || category ? "No discussions match." : "Nothing here right now."}</EmptyList>}
      {sections.map((s) => (
        <ListSection
          key={`${s.key} ${filter} ${category} ${sort} ${group} ${repo} ${search}`}
          title={s.title}
          items={s.items}
          shown={s.shown}
          head={["Discussion", "Where it stands", s.key === "closed" ? "Was open" : "Open for"]}
          row={(d) => {
            const { need: what, detail } = discussionNeed(d);
            const quiet = quietDays(d, now, config);
            return (
              <ListRow
                key={d.id}
                main={
                  <>
                    <PanelLink row panel={{ kind: "discussion", id: d.id }} list={order} className="font-medium [overflow-wrap:anywhere]">
                      {d.title}
                    </PanelLink>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
                      <Avatar login={d.author} size={16} />
                      <span>
                        {multiRepo && d.repo.split("/")[1]}#{d.number} by {d.author}
                        {group === ALL && ` · ${labelOf(d.group)}`} · {d.category} · {d.replyCount} {d.replyCount === 1 ? "reply" : "replies"}
                      </span>
                      {d.upvotes > 1 && <Pill tone="neutral" title="Upvotes">+{d.upvotes}</Pill>}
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
                    <span className="font-semibold tabular-nums mr-1.5 md:mr-0">{formatSpan(d.ageDays)}</span>
                    <span className="md:block md:mt-1 text-xs text-muted">
                      {!d.open ? `closed ${new Date(d.closedAt!).toLocaleDateString()}` : quiet == null ? "no replies" : `last reply ${formatSpan(quiet)} ago`}
                    </span>
                  </>
                }
              />
            );
          }}
        />
      ))}
      <p className="text-xs text-muted">Ages and last replies are in business days. Replies are from anyone but the author and bots. Discussions have no response target.</p>
    </>
  );
}
