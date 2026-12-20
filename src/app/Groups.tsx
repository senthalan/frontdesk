import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PrDeskConfig } from "../core/config";
import { GROUP_REQUEST_MAX, groupRequestUrl } from "../core/constants";
import { COMMUNITY, groupLabel, type GroupSource } from "../core/groups";
import { Pill } from "../ui/Parts";

// Group changes are queued page-wide: any drawer's group field adds to them,
// and one bar sends them all as a single prefilled GitHub issue. The page
// can't open a PR (no token); the group-request workflow turns the issue into
// one config PR. One PR, because separate PRs appending to the same list
// conflict.

type Changes = Record<string, string>; // login → group key ("community" = no group)

type GroupChanges = {
  config: PrDeskConfig;
  host: string | null;
  changes: Changes;
  setChange: (login: string, key: string | null) => void;
  clear: () => void;
};

const Ctx = createContext<GroupChanges | null>(null);

export function GroupChangesProvider({ config, host, children }: { config: PrDeskConfig; host: string | null; children: ReactNode }) {
  const [changes, setChanges] = useState<Changes>({});
  const setChange = (login: string, key: string | null) =>
    setChanges((c) => {
      const next = { ...c };
      if (key) next[login] = key;
      else delete next[login];
      return next;
    });
  return <Ctx.Provider value={{ config, host, changes, setChange, clear: () => setChanges({}) }}>{children}</Ctx.Provider>;
}

export function useGroupChanges(): GroupChanges {
  const c = useContext(Ctx);
  if (!c) throw new Error("useGroupChanges outside GroupChangesProvider");
  return c;
}

// The group line in every drawer (open PR, merged PR, person): the current
// group, and a way to queue a change or request it straight away.
export function GroupField({ login, group, source }: { login: string; group: string; source: GroupSource }) {
  const { config, host, changes, setChange } = useGroupChanges();
  const options = [{ key: COMMUNITY, label: config.community.label }, ...config.groups.map((g) => ({ key: g.key, label: g.label }))].filter(
    (o) => o.key !== group,
  );
  const pending = changes[login] ?? null;
  const [choice, setChoice] = useState(options[0]?.key ?? "");
  // Drawers are reused for the next person; start each from the first option.
  useEffect(() => setChoice(options[0]?.key ?? ""), [login, group]);

  return (
    <div>
      <span>{groupLabel(config, group)}</span>{" "}
      <span className="text-xs text-muted">({source === "member" ? "listed in config" : "not in any group"})</span>
      {host && options.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          {pending ? (
            <>
              <Pill tone="info">→ {groupLabel(config, pending)} · pending</Pill>
              <button onClick={() => setChange(login, null)} className="underline hover:text-fg">
                Undo
              </button>
            </>
          ) : (
            <>
              <span>Move to</span>
              <select
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                aria-label={`New group for @${login}`}
                className="bg-panel border border-border rounded px-1 py-0.5 text-fg"
              >
                {options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setChange(login, choice)}
                className="rounded border border-info-border bg-info-bg text-info-fg px-2 py-0.5"
              >
                Add to changes
              </button>
              <a
                href={groupRequestUrl(host, [{ login, key: choice, label: groupLabel(config, choice) }])}
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-fg"
              >
                or request now ↗
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Fixed at the bottom of every view while there are queued changes; hidden
// under an open side panel, which shows the pending change itself.
export function ChangesBar({ hidden }: { hidden: boolean }) {
  const { config, host, changes, setChange, clear } = useGroupChanges();
  const [sent, setSent] = useState(false);
  const people = Object.entries(changes).map(([login, key]) => ({ login, key, label: groupLabel(config, key) }));
  useEffect(() => setSent(false), [changes]);
  if (hidden || !host || people.length === 0) return null;
  const tooMany = people.length > GROUP_REQUEST_MAX;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-4xl flex flex-wrap items-center gap-2 rounded border border-info-border bg-panel px-3 py-2 text-xs shadow-lg">
      <span className="font-semibold">
        {people.length} group change{people.length === 1 ? "" : "s"}
      </span>
      {people.map((p) => (
        <span key={p.login} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
          <span className="font-mono">@{p.login}</span>
          <span className="text-muted">→ {p.label}</span>
          <button onClick={() => setChange(p.login, null)} aria-label={`Drop the change for @${p.login}`} className="text-muted hover:text-fg ml-0.5">
            ×
          </button>
        </span>
      ))}
      <span className="flex-1" />
      {sent && <span className="text-muted">Opened on GitHub: submit the issue there.</span>}
      <button onClick={clear} className="text-muted underline hover:text-fg">
        {sent ? "Done" : "Clear"}
      </button>
      {tooMany ? (
        <span className="text-danger-fg">At most {GROUP_REQUEST_MAX} per request</span>
      ) : (
        <a
          href={groupRequestUrl(host, people)}
          target="_blank"
          rel="noreferrer"
          onClick={() => setTimeout(() => setSent(true))}
          className="rounded border border-info-border bg-info-bg text-info-fg px-3 py-1.5 hover:border-fg"
          title="Opens one prefilled issue; a workflow turns it into a single config PR for a maintainer to merge"
        >
          Request on GitHub ↗
        </a>
      )}
    </div>
  );
}
