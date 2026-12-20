import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { COMMUNITY, groupLabel } from "../core/groups";
import { enabledSubjects } from "../subjects";
import { ThemeToggle } from "../ui/ThemeToggle";
import { formatRelative } from "../ui/Parts";
import { useDeskData } from "./data";
import { DeskContext, type Desk, type Panel, type View } from "./desk";
import { ChangesBar, GroupChangesProvider } from "./Groups";
import { Panels } from "./Panels";
import { readPref, readQuery, setQuery, writePref } from "./url";

// Views load on demand: the landing view's code comes first, the rest
// (charts, issue and discussion lists, people) when they're opened.
const VIEWS: Record<View, React.LazyExoticComponent<() => React.JSX.Element>> = {
  queue: lazy(() => import("../subjects/pulls/views/PullsView")),
  issues: lazy(() => import("../subjects/issues/views/IssuesView")),
  discussions: lazy(() => import("../subjects/discussions/views/DiscussionsView")),
  trends: lazy(() => import("./TrendsView")),
  people: lazy(() => import("./PeopleView")),
};

// Past this, the scheduled sync has probably stopped (GitHub pauses
// schedules on inactive repos) — say so instead of showing stale data quietly.
const STALE_MS = 3 * 60 * 60_000;
const isView = (v: string | null): v is View => !!v && v in VIEWS;

export function App() {
  const data = useDeskData();
  const { snap, loadError, now } = data;
  const config = snap?.config ?? null;

  const [view, setView] = useState<View>(() => {
    // "board" was a view until it was dropped; old links fall back to the queue.
    const v = readQuery("view") ?? readPref("prdesk.view");
    return isView(v) ? v : "queue";
  });
  const [groupChoice, setGroup] = useState<string | null>(readQuery("group"));
  const [repo, setRepo] = useState(readQuery("repo") ?? "");
  const [panel, setPanel] = useState<Panel>(null);

  const group = groupChoice ?? config?.defaultView ?? COMMUNITY;
  const views = useMemo(
    () => (config ? [...enabledSubjects(config).map((s) => ({ key: s.view as View, label: s.label })), { key: "trends" as View, label: "Trends" }, { key: "people" as View, label: "People" }] : []),
    [config],
  );
  // An old link to a view this desk doesn't have falls back to the queue.
  const shownView: View = config && !views.some((v) => v.key === view) ? "queue" : view;

  useEffect(() => {
    if (config) document.title = config.title;
  }, [config]);

  // Keep the shared filters in the URL; each view keeps its own keys.
  useEffect(() => {
    if (!config) return;
    setQuery("group", group === config.defaultView ? null : group);
    setQuery("repo", repo || null);
    setQuery("view", shownView === "queue" ? null : shownView);
  }, [config, group, repo, shownView]);

  const switchView = useCallback((v: View) => {
    setView(v);
    writePref("prdesk.view", v);
    window.scrollTo({ top: 0 });
  }, []);
  const closePanel = useCallback(() => setPanel(null), []);

  const desk: Desk | null = useMemo(
    () =>
      config && snap
        ? {
            ...data,
            config,
            host: snap.host,
            group,
            setGroup,
            repo,
            setRepo,
            multiRepo: config.repos.length > 1,
            labelOf: (key: string) => groupLabel(config, key),
            open: setPanel,
            switchView,
          }
        : null,
    [data, config, snap, group, repo, switchView],
  );

  if (!snap || !desk || !config) {
    return (
      <main className="min-h-screen px-6 py-16 max-w-xl mx-auto text-center">
        <h1 className="text-xl font-semibold">PR desk</h1>
        <p className="text-sm text-muted mt-2">{loadError ?? "Loading pull requests…"}</p>
      </main>
    );
  }

  const ViewComponent = VIEWS[shownView];
  const configUrl = snap.host ? `https://github.com/${snap.host}/edit/main/pr-desk.config.json` : null;
  const stale = now - Date.parse(snap.generatedAt) > STALE_MS;

  return (
    <DeskContext.Provider value={desk}>
      <GroupChangesProvider config={config} host={snap.host}>
        <main className="min-h-screen px-4 sm:px-6 pt-6 pb-24 max-w-7xl mx-auto">
          <header className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">{config.title}</h1>
              <p className="text-sm text-muted mt-0.5">{config.description ?? "Open pull requests by whose turn it is"}</p>
              <p className="text-xs text-muted mt-1 flex flex-wrap gap-x-3">
                {config.repos.map((r) => (
                  <a key={r} href={`https://github.com/${r}/pulls`} target="_blank" rel="noreferrer" className="font-mono hover:text-fg">
                    {r}
                  </a>
                ))}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <nav className="inline-flex rounded border border-border overflow-hidden" aria-label="View">
                {views.map((v) => (
                  <button
                    key={v.key}
                    onClick={() => switchView(v.key)}
                    aria-pressed={shownView === v.key}
                    className={`px-3 py-1.5 text-sm border-l border-border first:border-l-0 ${
                      shownView === v.key ? "bg-panel text-fg font-medium" : "text-muted hover:text-fg"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </nav>
              <span className="text-xs text-muted" title={new Date(snap.generatedAt).toLocaleString()}>
                Synced {formatRelative(snap.generatedAt)}
              </span>
              <ThemeToggle />
            </div>
          </header>

          {stale && (
            <div className="mb-4 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
              This data is from {new Date(snap.generatedAt).toLocaleString()}. The scheduled sync may have stopped; check the
              repository&apos;s Actions tab.
            </div>
          )}
          {loadError && (
            <div className="mb-4 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
              Couldn&apos;t reload data: {loadError}. Showing what was loaded earlier.
            </div>
          )}

          <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
            <ViewComponent key={shownView} />
          </Suspense>

          <footer className="mt-10 pt-4 border-t border-border text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Waiting times are in business days ({config.businessDays.timezone}). Groups come from the member lists in the
              config.
            </span>
            {configUrl && (
              <a href={configUrl} target="_blank" rel="noreferrer" className="underline hover:text-fg">
                Edit configuration
              </a>
            )}
            {snap.host && (
              <a href={`https://github.com/${snap.host}`} target="_blank" rel="noreferrer" className="underline hover:text-fg">
                Source
              </a>
            )}
          </footer>

          <Panels panel={panel} onClose={closePanel} />
          <ChangesBar hidden={panel !== null} />
        </main>
      </GroupChangesProvider>
    </DeskContext.Provider>
  );
}
