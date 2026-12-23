import { useEffect, useMemo } from "react";
import { ALL, inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar } from "../../../app/GroupBar";
import { PanelLink } from "../../../app/links";
import { readQuery, setQuery, useUrlState } from "../../../app/url";
import { durationText } from "../../../core/format";
import { EmptyList, FilterBar, ListRow, ListSection, PageTitle, SearchField } from "../../../ui/FilterBar";
import { Avatar, Pill, formatSpan } from "../../../ui/Parts";
import { targetsOf, type DerivedPr } from "../derive";
import { QUEUE_FILTERS, STAGE_FILTER, checksFailing, inFilter, isUnassigned, matchesSearch, prDue, prNeed, prWho, queueSections, type QueueFilter } from "../queue";
import { TONE_TEXT } from "./parts";

const isFilter = (v: string) => QUEUE_FILTERS.some((f) => f.key === v);
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

// The PR queue: what's waiting on us, most overdue first. One filter row, then
// sections by urgency; what's waiting on authors is there, closed.
export default function PullsView() {
  const { config, prs, board, boardError, group, repo, need, overview, labelOf, multiRepo } = useDesk();
  useEffect(() => need(["overview"]), [need]);
  // Older links: ?stage=<stage> and ?reviewer=<login>.
  const [filterS, setFilter] = useUrlState("filter", STAGE_FILTER[readQuery("stage") ?? ""] ?? "us", { valid: isFilter });
  const [search, setSearch] = useUrlState("q", readQuery("reviewer") ?? "");
  useEffect(() => {
    if (readQuery("stage")) setQuery("filter", filterS);
    if (readQuery("reviewer")) setQuery("q", search);
    setQuery("stage", null);
    setQuery("reviewer", null);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const filter = filterS as QueueFilter;

  const inScope = useMemo(() => inGroup(inRepo(prs, repo), group), [prs, repo, group]);
  const found = useMemo(() => inScope.filter((p) => matchesSearch(p, search)), [inScope, search]);
  const sections = useMemo(() => queueSections(found, filter), [found, filter]);
  const order = useMemo(() => sections.flatMap((s) => s.prs.map((p) => p.id)), [sections]);
  const chips = useMemo(
    () => QUEUE_FILTERS.map((f) => ({ ...f, count: inFilter(found, f.key).length })).filter((f) => f.key !== "drafts" || f.count > 0 || filter === "drafts"),
    [found, filter],
  );

  const us = inFilter(inScope, "us");
  const past = inFilter(inScope, "past").length;
  const longest = Math.round(us.reduce((m, p) => Math.max(m, p.waitingBusinessDays ?? 0), 0));
  const typical = overview?.scopes[repo]?.[group]?.pulls?.recent.medianFirstResponseH ?? null;
  const scope = group === ALL || !config.groups.length ? "" : `${labelOf(group)} `;
  const targets = targetsOf(config);

  if (!board) return <EmptyList>{boardError ? `Couldn’t load pull requests: ${boardError}` : "Loading pull requests…"}</EmptyList>;

  return (
    <>
      <GroupBar />
      <PageTitle title={us.length ? `${us.length} ${scope}${us.length === 1 ? "PR is" : "PRs are"} waiting on us, ${past || "none"} past target` : `No ${scope}PRs are waiting on us`}>
        {us.length > 0 && `The longest has waited ${longest < 1 ? "less than a business day" : n(longest, "business day", "business days")}. `}
        {typical != null && `Typical first response over the last 90 days: ${durationText(typical)}.`}
      </PageTitle>
      <FilterBar label="Show" options={chips} value={filter} onChange={setFilter}>
        <SearchField value={search} onChange={setSearch} placeholder="Search PRs or people" label="Search pull requests by number, title, label, author or reviewer" />
      </FilterBar>
      {sections.length === 0 && (
        <EmptyList>
          {search ? "No pull requests match." : filter === "approved" ? "No approved pull requests are waiting to merge." : "Nothing here right now."}
        </EmptyList>
      )}
      {sections.map((s) => (
        <ListSection
          // A new filter, group or search starts each section from its first rows.
          key={`${s.key} ${filter} ${group} ${repo} ${search}`}
          title={s.title}
          items={s.prs}
          shown={s.shown}
          head={["Pull request", "What it needs", "Waiting"]}
          row={(p) => <Row key={p.id} pr={p} order={order} showRepo={multiRepo} groupName={group === ALL ? labelOf(p.group) : null} />}
        />
      ))}
      <p className="text-xs text-muted">
        Waiting time is in business days once it&apos;s our turn, and calendar days while it&apos;s the author&apos;s. Targets: first review{" "}
        {n(targets.firstReview, "day", "days")}, another look {n(targets.reReview, "day", "days")}, merge {n(targets.merge, "day", "days")}.
      </p>
    </>
  );
}

function Row({ pr, order, showRepo, groupName }: { pr: DerivedPr; order: string[]; showRepo: boolean; groupName: string | null }) {
  const due = prDue(pr);
  return (
    <ListRow
      main={
        <>
          <PanelLink row panel={{ kind: "pr", id: pr.id }} list={order} className="font-medium [overflow-wrap:anywhere]">
            {pr.title}
          </PanelLink>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
            <Avatar login={pr.author} size={16} />
            <span>
              {showRepo && pr.repo.split("/")[1]}#{pr.number} by {pr.author}
              {groupName && ` · ${groupName}`} · <span className="text-ok-fg">+{pr.additions}</span>{" "}
              <span className="text-danger-fg">−{pr.deletions}</span>
            </span>
            {checksFailing(pr) && <Pill tone="danger" title="Latest commit's checks failed">Checks failing</Pill>}
          </div>
        </>
      }
      status={
        <>
          <span className="mr-1.5 md:mr-0">{prNeed(pr)}</span>
          <span className="md:block md:mt-1 text-xs text-muted [overflow-wrap:anywhere]">
            {isUnassigned(pr) ? <Pill tone="warn" title="Nobody has reviewed it or been asked to">No reviewer yet</Pill> : prWho(pr)}
          </span>
        </>
      }
      time={
        <>
          <span className="font-semibold tabular-nums mr-1.5 md:mr-0">{formatSpan(pr.onUs ? pr.waitingBusinessDays : pr.waitingDays)}</span>
          <span className={`md:block md:mt-1 text-xs ${TONE_TEXT[due.tone]}`}>{due.text}</span>
        </>
      }
    />
  );
}
