import { useMemo, useState } from "react";
import type { PrDeskConfig } from "../lib/config";
import { GROUP_REQUEST_MAX, groupRequestUrl } from "../lib/constants";
import { groupLabel } from "../lib/derive";
import type { HistoryFile } from "../lib/snapshot";
import { median, mergedByAuthor, type UnlistedAuthor } from "../lib/trends";
import { Avatar, Pill, formatHours } from "./Parts";
import { SidePanel } from "./SidePanel";

const SHOWN = 15;
const PRS_SHOWN = 30;

const day = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

// Community is "everyone not listed", so it quietly absorbs teammates who were
// never added to the config. This lists them like the queue; a row opens the
// person in a side panel where they can be picked for a group. Picks collect
// into one request: the page can't open a PR (no token), so it opens one
// prefilled issue and the group-request workflow turns it into a config PR.
// One PR for everyone, because separate PRs appending to the same list conflict.
export function UnlistedPeople({
  authors,
  history,
  config,
  host,
  period,
  repo,
}: {
  authors: UnlistedAuthor[];
  history: HistoryFile;
  config: PrDeskConfig;
  host: string;
  period: string;
  repo: string | null;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<UnlistedAuthor | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? authors : authors.slice(0, SHOWN);
  const people = Object.entries(picked).map(([login, key]) => ({ login, key, label: groupLabel(config, key) }));
  const tooMany = people.length > GROUP_REQUEST_MAX;
  const pick = (login: string, key: string | null) =>
    setPicked((p) => {
      const next = { ...p };
      if (key) next[login] = key;
      else delete next[login];
      return next;
    });

  return (
    <section>
      <div className="flex items-baseline gap-2 mb-2">
        <h2 className="text-sm font-semibold">Not in any group</h2>
        <span className="text-xs text-muted">{authors.length}</span>
        <span className="text-xs text-muted truncate">
          · had PRs merged ({period.toLowerCase()}) but no group lists them, so they count as {config.community.label}
        </span>
      </div>
      <div className="bg-panel border border-border rounded overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead className="text-muted text-xs border-b border-border">
            <tr>
              <th className="text-left font-normal px-3 py-2">Person</th>
              <th className="text-right font-normal px-3 py-2 w-24">Merged</th>
              <th className="text-left font-normal px-3 py-2 w-32">Last merged</th>
              <th className="text-left font-normal px-3 py-2 w-36">Group</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr
                key={a.login}
                tabIndex={0}
                onClick={() => setOpen(a)}
                onKeyDown={(e) => e.key === "Enter" && setOpen(a)}
                className="border-b border-border last:border-b-0 hover:bg-bg/60 cursor-pointer focus:outline-none focus-visible:bg-bg/60"
              >
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <Avatar login={a.login} size={20} />
                    <span className="font-mono">@{a.login}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">{a.merged}</td>
                <td className="px-3 py-2.5 text-xs text-muted">{day(a.lastMergedAt)}</td>
                <td className="px-3 py-2.5 text-xs">
                  {picked[a.login] ? (
                    <Pill tone="info" title="Picked; not requested yet">
                      → {groupLabel(config, picked[a.login])}
                    </Pill>
                  ) : (
                    <span className="text-muted">{config.community.label}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {authors.length > SHOWN && (
          <div className="px-3 py-2 border-t border-border">
            <button onClick={() => setShowAll((v) => !v)} className="text-xs text-muted underline hover:text-fg">
              {showAll ? "Show fewer" : `Show all ${authors.length}`}
            </button>
          </div>
        )}
      </div>

      {people.length > 0 && (
        <div className="sticky bottom-3 z-30 mt-3 flex flex-wrap items-center gap-2 rounded border border-info-border bg-panel px-3 py-2 text-xs shadow-lg">
          <span className="font-semibold">
            {people.length} picked
          </span>
          {people.map((p) => (
            <span key={p.login} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
              <span className="font-mono">@{p.login}</span>
              <span className="text-muted">→ {p.label}</span>
              <button onClick={() => pick(p.login, null)} aria-label={`Unpick @${p.login}`} className="text-muted hover:text-fg ml-0.5">
                ×
              </button>
            </span>
          ))}
          <span className="flex-1" />
          <button onClick={() => setPicked({})} className="text-muted underline hover:text-fg">
            Clear
          </button>
          {tooMany ? (
            <span className="text-danger-fg">At most {GROUP_REQUEST_MAX} people per request</span>
          ) : (
            <a
              href={groupRequestUrl(host, people)}
              target="_blank"
              rel="noreferrer"
              className="rounded border border-info-border bg-info-bg text-info-fg px-3 py-1.5 hover:border-fg"
            >
              Request on GitHub ↗
            </a>
          )}
        </div>
      )}

      {open && (
        <PersonDrawer
          person={open}
          period={period}
          history={history}
          config={config}
          host={host}
          repo={repo}
          picked={picked[open.login] ?? null}
          onPick={(key) => pick(open.login, key)}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

function PersonDrawer({
  person,
  period,
  history,
  config,
  host,
  repo,
  picked,
  onPick,
  onClose,
}: {
  person: UnlistedAuthor;
  period: string;
  history: HistoryFile;
  config: PrDeskConfig;
  host: string;
  repo: string | null;
  picked: string | null;
  onPick: (key: string | null) => void;
  onClose: () => void;
}) {
  const { login } = person;
  const [choice, setChoice] = useState(picked ?? config.groups[0].key);
  const prs = useMemo(() => mergedByAuthor(history, config, login, repo), [history, config, login, repo]);
  const responses = prs.flatMap((p) => (p.firstResponseH == null ? [] : [p.firstResponseH]));
  const choiceLabel = groupLabel(config, choice);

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
      <p className="mt-2 text-xs text-muted">
        In {config.community.label} because no group in the config lists them.
      </p>

      <dl className="mt-4 grid grid-cols-[130px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">Merged</dt>
        <dd>
          {person.merged} <span className="text-xs text-muted">({period.toLowerCase()}) · {prs.length} in all</span>
        </dd>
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

      <h3 className="mt-6 mb-2 text-sm font-semibold">Put in a group</h3>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Group for @${login}`}>
        {config.groups.map((g) => (
          <button
            key={g.key}
            role="radio"
            aria-checked={choice === g.key}
            onClick={() => setChoice(g.key)}
            className={`rounded border px-2.5 py-1 text-sm ${
              choice === g.key ? "border-info-border bg-info-bg text-info-fg" : "border-border text-muted hover:text-fg"
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {picked === choice ? (
          <>
            <Pill tone="info">Picked for {choiceLabel}</Pill>
            <button onClick={() => onPick(null)} className="text-xs text-muted underline hover:text-fg">
              Unpick
            </button>
          </>
        ) : (
          <button onClick={() => onPick(choice)} className="rounded border border-info-border bg-info-bg text-info-fg px-3 py-1.5">
            {picked ? `Change to ${choiceLabel}` : `Pick for ${choiceLabel}`}
          </button>
        )}
        <a
          href={groupRequestUrl(host, [{ login, key: choice, label: choiceLabel }])}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted underline hover:text-fg"
        >
          or request just @{login} ↗
        </a>
      </div>
      <p className="mt-2 text-xs text-muted">
        Picks collect in the bar under the list, so several people go out as one request: a prefilled GitHub issue that a
        workflow turns into a single config PR for a maintainer to merge.
      </p>

      <h3 className="mt-6 mb-2 text-sm font-semibold">Merged pull requests</h3>
      <ul className="space-y-2">
        {prs.slice(0, PRS_SHOWN).map((p) => (
          <li key={`${p.repo}#${p.number}`} className="text-sm">
            <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline block truncate" title={p.title}>
              <span className="text-muted font-mono text-xs mr-1.5">
                {config.repos.length > 1 ? p.repo.split("/")[1] : ""}#{p.number}
              </span>
              {p.title}
            </a>
            <div className="text-xs text-muted">
              merged {day(p.mergedAt)} · took {formatHours(p.timeToMergeH)}
              {p.mergedBy ? ` · by @${p.mergedBy}` : ""}
            </div>
          </li>
        ))}
      </ul>
      {prs.length > PRS_SHOWN && <p className="mt-2 text-xs text-muted">and {prs.length - PRS_SHOWN} older</p>}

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
