import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { COMMUNITY, groupLabel } from "../core/groups";
import type { DeskConfig } from "../core/config";
import { enabledSubjects } from "../subjects";
import { ThemeToggle } from "../ui/ThemeToggle";
import { formatRelative } from "../ui/Parts";
import { useDeskData } from "./data";
import { DeskContext, type Desk, type Panel, type View } from "./desk";
import { ChangesBar, GroupChangesProvider } from "./Groups";
import { Panels } from "./Panels";
import { readQuery, setQuery } from "./url";

// Views load on demand: the landing view's code comes first, the rest
// (charts, issue and discussion lists, people) when they're opened.
const VIEWS: Record<View, React.LazyExoticComponent<() => React.JSX.Element>> = {
  overview: lazy(() => import("./Overview")),
  queue: lazy(() => import("../subjects/pulls/views/PullsView")),
  issues: lazy(() => import("../subjects/issues/views/IssuesView")),
  discussions: lazy(() => import("../subjects/discussions/views/DiscussionsView")),
  insights: lazy(() => import("./InsightsView")),
  people: lazy(() => import("./PeopleView")),
  about: lazy(() => import("./About")),
};

// The header tabs this config has, in order.
function viewsFor(config: DeskConfig): { key: View; label: string }[] {
  return [
    { key: "overview", label: "Overview" },
    ...enabledSubjects(config).map((s) => ({ key: s.view as View, label: s.label })),
    { key: "insights", label: "Insights" },
    ...(config.people.enabled ? [{ key: "people" as View, label: "People" }] : []),
    { key: "about", label: "About" },
  ];
}

const LANDING: Record<DeskConfig["site"]["landing"], View> = { overview: "overview", pulls: "queue", issues: "issues", discussions: "discussions" };

// The view a link asks for. "trends" is Insights' old name and "board" a view
// that was dropped; a queue filter without a view (the bookmarkable
// `?reviewer=<login>`) still means the queue.
function linkedView(): View | null {
  const v = readQuery("view");
  if (v === "trends") return "insights";
  if (v === "board") return "queue";
  if (v && v in VIEWS) return v as View;
  if (!v && (readQuery("reviewer") || readQuery("stage"))) return "queue";
  return null;
}

// Past this, the scheduled sync has probably stopped (GitHub pauses
// schedules on inactive repos) — say so instead of showing stale data quietly.
const STALE_MS = 3 * 60 * 60_000;

export function App() {
  const data = useDeskData();
  const { site, loadError, now } = data;
  const config = site?.config ?? null;

  // null until chosen: then the config's landing view.
  const [view, setView] = useState<View | null>(linkedView);
  const [groupChoice, setGroup] = useState<string | null>(readQuery("group"));
  const [repo, setRepo] = useState(readQuery("repo") ?? "");
  const [panel, setPanel] = useState<Panel>(null);

  const group = groupChoice ?? config?.site.defaultGroup ?? COMMUNITY;
  const views = useMemo(() => (config ? viewsFor(config) : []), [config]);
  const landing = config ? LANDING[config.site.landing] : "overview";
  // A link to a view this desk doesn't have falls back to the landing view.
  const shownView: View = view && views.some((v) => v.key === view) ? view : landing;

  useEffect(() => {
    if (config) document.title = config.site.title;
  }, [config]);

  // Keep the shared filters in the URL; each view keeps its own keys.
  useEffect(() => {
    if (!config) return;
    setQuery("group", group === config.site.defaultGroup ? null : group);
    setQuery("repo", repo || null);
    setQuery("view", shownView === landing ? null : shownView);
  }, [config, group, repo, shownView, landing]);

  const switchView = useCallback((v: View) => {
    setView(v);
    window.scrollTo({ top: 0 });
  }, []);
  const closePanel = useCallback(() => setPanel(null), []);

  const desk: Desk | null = useMemo(
    () =>
      config && site
        ? {
            ...data,
            config,
            host: site.host,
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
    [data, config, site, group, repo, switchView],
  );

  if (!site || !desk || !config) {
    return (
      <main className="min-h-screen px-6 py-16 max-w-xl mx-auto text-center">
        <h1 className="text-xl font-semibold">Front desk</h1>
        <p className="text-sm text-muted mt-2">{loadError ?? "Loading…"}</p>
      </main>
    );
  }

  const ViewComponent = VIEWS[shownView];
  const configUrl = site.host ? `https://github.com/${site.host}/edit/main/desk.config.json` : null;
  const stale = now - Date.parse(site.generatedAt) > STALE_MS;
  const reloadError = loadError ?? data.boardError;

  return (
    <DeskContext.Provider value={desk}>
      <GroupChangesProvider config={config} host={site.host}>
        <main className="min-h-screen px-4 sm:px-6 pt-6 pb-24 max-w-7xl mx-auto">
          <header className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">{config.site.title}</h1>
              {config.site.description && <p className="text-sm text-muted mt-0.5">{config.site.description}</p>}
              <p className="text-xs text-muted mt-1 flex flex-wrap gap-x-3">
                {config.repos.map((r) => (
                  <a key={r} href={`https://github.com/${r}`} target="_blank" rel="noreferrer" className="font-mono hover:text-fg">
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
              <span className="text-xs text-muted" title={new Date(site.generatedAt).toLocaleString()}>
                Synced {formatRelative(site.generatedAt)}
              </span>
              <ThemeToggle />
            </div>
          </header>

          {stale && (
            <div className="mb-4 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
              This data is from {new Date(site.generatedAt).toLocaleString()}. The scheduled sync may have stopped; check the
              repository&apos;s Actions tab.
            </div>
          )}
          {reloadError && (
            <div className="mb-4 border border-warn-border bg-warn-bg text-warn-fg rounded p-3 text-sm">
              Couldn&apos;t load data: {reloadError}. Showing what was loaded earlier, if anything.
            </div>
          )}

          <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
            <ViewComponent key={shownView} />
          </Suspense>

          <footer className="mt-10 pt-4 border-t border-border text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Times are in business days ({config.calendar.timezone}). Groups come from the member lists in the config. We
              measure how the project responds, not individuals.
            </span>
            {configUrl && (
              <a href={configUrl} target="_blank" rel="noreferrer" className="underline hover:text-fg">
                Edit configuration
              </a>
            )}
            {site.host && (
              <a href={`https://github.com/${site.host}`} target="_blank" rel="noreferrer" className="underline hover:text-fg">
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
