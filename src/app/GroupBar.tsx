import { createPortal } from "react-dom";
import { COMMUNITY } from "../core/groups";
import { ALL, useDesk } from "./desk";

const SELECT = "h-9 min-w-0 max-w-[132px] sm:max-w-[220px] px-2 rounded border border-border bg-panel text-sm";

// The group and repo filters. They sit in the page header, but each view
// renders its own: Overview has no group filter, and People has no "All".
// No counts here: next to a page's own headline they read as a second,
// different total. Overview compares the groups.
export function GroupBar({
  withAll = true,
  shown,
}: {
  withAll?: boolean;
  // The group to show, when the view shows something other than `group`.
  shown?: string;
}) {
  const { config, group, setGroup, filterSlot } = useDesk();
  const options = [
    { key: COMMUNITY, label: config.community.label },
    ...config.groups.map((g) => ({ key: g.key, label: g.label })),
    ...(withAll ? [{ key: ALL, label: "All groups" }] : []),
  ];
  if (!filterSlot) return null;
  return createPortal(
    <>
      <RepoSelect />
      {config.groups.length > 0 && (
        <select value={shown ?? group} onChange={(e) => setGroup(e.target.value)} aria-label="Group" className={SELECT}>
          {options.map((o) => (
            <option key={o.key} value={o.key}>{o.label}</option>
          ))}
        </select>
      )}
    </>,
    filterSlot,
  );
}

// Only the repo filter, for a view that shows every group at once.
export function RepoBar() {
  const { filterSlot } = useDesk();
  return filterSlot ? createPortal(<RepoSelect />, filterSlot) : null;
}

function RepoSelect() {
  const { config, repo, setRepo, multiRepo } = useDesk();
  if (!multiRepo) return null;
  return (
    <select value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository" className={SELECT}>
      <option value="">All repositories</option>
      {config.repos.map((r) => (
        <option key={r} value={r}>{r}</option>
      ))}
    </select>
  );
}

// Subject-level tabs (issue kind, discussion category, Trends subject) that
// sit at the top of the view.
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
