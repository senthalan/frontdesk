import { COMMUNITY } from "../core/groups";
import { ALL, useDesk } from "./desk";

// Group tabs with counts, and the repo filter when there's more than one repo.
// Every view shows it under its own subject tabs.
export function GroupBar({
  counts,
  withAll = true,
  shown,
}: {
  counts: Record<string, number>;
  withAll?: boolean;
  // The tab to highlight, when the view shows something other than `group`.
  shown?: string;
}) {
  const { config, group, setGroup, repo, setRepo, multiRepo } = useDesk();
  const tabs = [
    { key: COMMUNITY, label: config.community.label },
    ...config.groups.map((g) => ({ key: g.key, label: g.label })),
    ...(withAll ? [{ key: ALL, label: "All" }] : []),
  ];
  const active = shown ?? group;
  return (
    <nav className="flex flex-wrap items-center gap-1 mb-4" aria-label="Group">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => setGroup(t.key)}
          aria-pressed={active === t.key}
          className={`px-3 py-1.5 rounded text-sm border ${
            active === t.key ? "bg-panel border-muted text-fg font-medium" : "border-transparent text-muted hover:text-fg"
          }`}
        >
          {t.label} <span className="text-muted font-normal">{counts[t.key] ?? 0}</span>
        </button>
      ))}
      {multiRepo && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            aria-label="Repository"
            className="px-2 py-1.5 rounded border border-border bg-panel text-sm"
          >
            <option value="">All repositories</option>
            {config.repos.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
      )}
    </nav>
  );
}

// Subject-level tabs (issue kind, discussion category, Trends subject) that
// sit above the group tabs.
export function SubjectTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <nav className="flex flex-wrap gap-1 border-b border-border mb-3" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          aria-pressed={value === t.key}
          className={`px-3 py-2 text-sm -mb-px border-b-2 ${
            value === t.key ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"
          }`}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}
