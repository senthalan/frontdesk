import { useMemo, useState } from "react";
import type { PrDeskConfig } from "../lib/config";
import { COMMUNITY, groupLabel, type DerivedPr } from "../lib/derive";
import type { Person } from "../lib/people";
import type { HistoryFile } from "../lib/snapshot";
import { median, mergedByAuthor, type MonthPr } from "../lib/trends";
import { GroupField, useGroupChanges } from "./Groups";
import { Avatar, Pill, StagePill, formatHours } from "./Parts";
import { SidePanel } from "./SidePanel";

const SHOWN = 50;
const PRS_SHOWN = 30;

type SortKey = "login" | "open" | "merged" | "lastActive";
type Sort = { key: SortKey; desc: boolean };

const COLUMNS: { key: SortKey; label: string; align: "left" | "right"; width: string; firstDesc: boolean }[] = [
  { key: "login", label: "Person", align: "left", width: "", firstDesc: false },
  { key: "open", label: "Open PRs", align: "right", width: "w-28", firstDesc: true },
  { key: "merged", label: "Merged", align: "right", width: "w-28", firstDesc: true },
  { key: "lastActive", label: "Last active", align: "left", width: "w-36", firstDesc: true },
];

const VALUE: Record<Exclude<SortKey, "login">, (p: Person) => number> = {
  open: (p) => p.open,
  merged: (p) => p.merged,
  lastActive: (p) => p.lastActiveAt ?? 0,
};

function sortPeople(people: Person[], { key, desc }: Sort): Person[] {
  const byLogin = (a: Person, b: Person) => a.login.localeCompare(b.login, undefined, { sensitivity: "base" });
  const cmp =
    key === "login"
      ? byLogin
      : (a: Person, b: Person) => VALUE[key](a) - VALUE[key](b) || (desc ? -1 : 1) * byLogin(a, b);
  return people.slice().sort((a, b) => (desc ? -cmp(a, b) : cmp(a, b)));
}

export const day = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

// Everyone, by group, laid out like the queue. A row opens the person's
// drawer, where their group can be changed.
export function People({
  people,
  config,
  group,
  onOpen,
}: {
  people: Person[];
  config: PrDeskConfig;
  group: string; // tab: a group key, "community" or "all"
  onOpen: (login: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "merged", desc: true });
  const { changes } = useGroupChanges();
  const text = search.trim().toLowerCase();
  const matching = useMemo(
    () => sortPeople(text ? people.filter((p) => p.login.toLowerCase().includes(text)) : people, sort),
    [people, text, sort],
  );
  // A new column starts in its natural order (counts and dates biggest first);
  // the same column again flips it.
  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: COLUMNS.find((c) => c.key === key)!.firstDesc }));
  const keys = group === "all" ? [COMMUNITY, ...config.groups.map((g) => g.key)] : [group];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by login"
          aria-label="Filter people"
          className="px-2.5 py-1.5 rounded border border-border bg-panel w-64 max-w-full"
        />
        <span className="text-xs text-muted">
          Everyone who has opened a PR (bots aside) or is listed in the config. Open a person to change their group.
        </span>
      </div>
      {keys.map((k) => (
        <PeopleSection
          key={k}
          title={groupLabel(config, k)}
          hint={k === COMMUNITY ? "not in any group's member list" : "listed in the config"}
          people={matching.filter((p) => p.group === k)}
          config={config}
          changes={changes}
          sort={sort}
          onSort={onSort}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

function PeopleSection({
  title,
  hint,
  people,
  config,
  changes,
  sort,
  onSort,
  onOpen,
}: {
  title: string;
  hint: string;
  people: Person[];
  config: PrDeskConfig;
  changes: Record<string, string>;
  sort: Sort;
  onSort: (key: SortKey) => void;
  onOpen: (login: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? people : people.slice(0, SHOWN);
  return (
    <section>
      <div className="flex items-baseline gap-2 mb-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-xs text-muted">{people.length}</span>
        <span className="text-xs text-muted truncate">· {hint}</span>
      </div>
      {people.length === 0 ? (
        <div className="bg-panel border border-border rounded p-6 text-center text-sm text-muted">Nobody here.</div>
      ) : (
        <div className="bg-panel border border-border rounded overflow-x-auto">
          <table className="w-full text-sm min-w-[600px]">
            <thead className="text-muted text-xs border-b border-border">
              <tr>
                {COLUMNS.map((c) => {
                  const active = sort.key === c.key;
                  return (
                    <th
                      key={c.key}
                      aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
                      className={`font-normal px-3 py-2 ${c.width} ${c.align === "right" ? "text-right" : "text-left"}`}
                    >
                      <button
                        onClick={() => onSort(c.key)}
                        className={`inline-flex items-center gap-1 hover:text-fg ${active ? "text-fg" : ""}`}
                      >
                        {c.label}
                        <span aria-hidden="true" className={active ? "" : "opacity-0"}>
                          {active && !sort.desc ? "↑" : "↓"}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr
                  key={p.login}
                  tabIndex={0}
                  onClick={() => onOpen(p.login)}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(p.login)}
                  className="border-b border-border last:border-b-0 hover:bg-bg/60 cursor-pointer focus:outline-none focus-visible:bg-bg/60"
                >
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2">
                      <Avatar login={p.login} size={20} />
                      <span className="font-mono">@{p.login}</span>
                      {changes[p.login] && (
                        <Pill tone="info" title="Pending group change, not requested yet">
                          → {groupLabel(config, changes[p.login])}
                        </Pill>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs">{p.open || <span className="text-muted">0</span>}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs">{p.merged || <span className="text-muted">0</span>}</td>
                  <td className="px-3 py-2.5 text-xs text-muted">{p.lastActiveAt ? day(p.lastActiveAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {people.length > SHOWN && (
            <div className="px-3 py-2 border-t border-border">
              <button onClick={() => setShowAll((v) => !v)} className="text-xs text-muted underline hover:text-fg">
                {showAll ? "Show fewer" : `Show all ${people.length}`}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function PersonDrawer({
  person,
  history,
  config,
  openPrs,
  repo,
  onOpenPr,
  onOpenMerged,
  onClose,
}: {
  person: Person;
  history: HistoryFile | null;
  config: PrDeskConfig;
  openPrs: DerivedPr[];
  repo: string | null;
  onOpenPr: (id: string) => void;
  onOpenMerged: (pr: MonthPr) => void;
  onClose: () => void;
}) {
  const { login } = person;
  const prs = useMemo(() => (history ? mergedByAuthor(history, config, login, repo) : []), [history, config, login, repo]);
  const responses = prs.flatMap((p) => (p.firstResponseH == null ? [] : [p.firstResponseH]));

  return (
    <SidePanel label={`@${login}`} onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <a href={`https://github.com/${login}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 hover:underline">
          <Avatar login={login} size={36} />
          <span className="text-base font-semibold font-mono">@{login}</span>
        </a>
        <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none" aria-label="Close">
          ×
        </button>
      </div>

      <dl className="mt-4 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">Group</dt>
        <dd>
          <GroupField login={login} group={person.group} source={person.source} />
        </dd>
        <dt className="text-muted">Open PRs</dt>
        <dd>{openPrs.length}</dd>
        <dt className="text-muted">Merged</dt>
        <dd>{prs.length}</dd>
        {prs.length > 0 && (
          <>
            <dt className="text-muted">First merged</dt>
            <dd className="text-xs">{day(prs[prs.length - 1].mergedAt)}</dd>
            <dt className="text-muted">Last merged</dt>
            <dd className="text-xs">{day(prs[0].mergedAt)}</dd>
            <dt className="text-muted">Time to merge</dt>
            <dd className="text-xs">median {formatHours(median(prs.map((p) => p.timeToMergeH)))}</dd>
            <dt className="text-muted">First response</dt>
            <dd className="text-xs">median {formatHours(median(responses))}</dd>
          </>
        )}
      </dl>

      {openPrs.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 text-sm font-semibold">Open pull requests</h3>
          <ul className="space-y-1">
            {openPrs.map((p) => (
              <li key={p.id}>
                <button onClick={() => onOpenPr(p.id)} className="w-full text-left rounded px-1.5 py-1 -mx-1.5 hover:bg-bg/60">
                  <span className="block truncate text-sm" title={p.title}>
                    <span className="text-muted font-mono text-xs mr-1.5">
                      {config.repos.length > 1 ? p.repo.split("/")[1] : ""}#{p.number}
                    </span>
                    {p.title}
                  </span>
                  <span className="mt-0.5 block">
                    <StagePill stage={p.stage} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {prs.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 text-sm font-semibold">Merged pull requests</h3>
          <ul className="space-y-1">
            {prs.slice(0, PRS_SHOWN).map((p) => (
              <li key={`${p.repo}#${p.number}`}>
                <button onClick={() => onOpenMerged(p)} className="w-full text-left rounded px-1.5 py-1 -mx-1.5 hover:bg-bg/60">
                  <span className="block truncate text-sm" title={p.title}>
                    <span className="text-muted font-mono text-xs mr-1.5">
                      {config.repos.length > 1 ? p.repo.split("/")[1] : ""}#{p.number}
                    </span>
                    {p.title}
                  </span>
                  <span className="block text-xs text-muted">
                    merged {day(p.mergedAt)} · took {formatHours(p.timeToMergeH)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {prs.length > PRS_SHOWN && <p className="mt-2 text-xs text-muted">and {prs.length - PRS_SHOWN} older</p>}
        </>
      )}

      <a
        href={`https://github.com/${login}`}
        target="_blank"
        rel="noreferrer"
        className="mt-6 inline-block px-3 py-1.5 rounded border border-border hover:border-muted text-sm"
      >
        Open profile on GitHub ↗
      </a>
    </SidePanel>
  );
}
