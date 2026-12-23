import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { daysOffText } from "../core/format";
import { COMMUNITY, groupLabel } from "../core/groups";
import type { DeskConfig } from "../core/config";
import { subjectOn } from "../core/subjects";
import { enabledSubjects } from "../subjects";
import { ThemeToggle } from "../ui/ThemeToggle";
import { formatRelative } from "../ui/Parts";
import { useDeskData } from "./data";
import { DeskContext, type Desk, type Panel, type View } from "./desk";
import { ChangesBar, GroupChangesProvider } from "./Groups";
import { Panels } from "./Panels";
import { ViewLink } from "./links";
import { PANEL_KEYS, dropPanelUrl, onPopState, openPanelUrl, panelDepth, panelUrl, pushUrl, readQuery, setQuery, viewUrl, type PanelKey } from "./url";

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
// Scheduled runs are often 5-7 h apart, so a shorter limit cried wolf; the
// header always says how old the data is.
const STALE_MS = 12 * 60 * 60_000;

// Items are "owner/name#12" everywhere; a desk with one repo writes just the
// number in links.
const panelValue = (id: string, config: DeskConfig) => (config.repos.length === 1 ? id.split("#")[1] : id);

// Where a panel lives in the URL. A merged PR uses ?pr= like an open one.
function panelKeyValue(p: NonNullable<Panel>, config: DeskConfig): [PanelKey, string] {
  if (p.kind === "person") return ["person", p.login];
  if (p.kind === "merged") return ["pr", panelValue(`${p.pr.repo}#${p.pr.number}`, config)];
  return [p.kind, panelValue(p.id, config)];
}

function linkedPanel(config: DeskConfig): Panel {
  for (const k of PANEL_KEYS) {
    const v = readQuery(k);
    if (!v) continue;
    if (k === "person") return config.people.enabled ? { kind: "person", login: v } : null;
    if (!subjectOn(config, k === "pr" ? "pulls" : k === "issue" ? "issues" : "discussions")) return null;
    const id = v.includes("#") ? v : `${config.repos[0]}#${v}`;
    return /^[^#]+#\d+$/.test(id) ? { kind: k, id } : null;
  }
  return null;
}

export function App() {
  const data = useDeskData();
  const { site, loadError, now } = data;
  const config = site?.config ?? null;

  // null until chosen: then the config's landing view.
  const [view, setView] = useState<View | null>(linkedView);
  const [groupChoice, setGroup] = useState<string | null>(readQuery("group"));
  const [repo, setRepo] = useState(readQuery("repo") ?? "");
  const [panel, setPanel] = useState<Panel>(null);
  const [panelList, setPanelList] = useState<string[]>([]);
  // Changes on every move between views, so the view re-reads its URL keys.
  const [visit, setVisit] = useState(0);
  const [filterSlot, setFilterSlot] = useState<HTMLElement | null>(null);
  // What had focus when the panel opened, to go back to.
  const opener = useRef<Element | null>(null);

  const group = groupChoice ?? config?.site.defaultGroup ?? COMMUNITY;
  const views = useMemo(() => (config ? viewsFor(config) : []), [config]);
  const landing = config ? LANDING[config.site.landing] : "overview";
  // A link to a view this desk doesn't have falls back to the landing view.
  const shownView: View = view && views.some((v) => v.key === view) ? view : landing;

  const viewLabel = views.find((v) => v.key === shownView)?.label;
  useEffect(() => {
    if (config) document.title = shownView === landing ? config.site.title : `${viewLabel} · ${config.site.title}`;
  }, [config, shownView, landing, viewLabel]);

  // Keep the shared filters in the URL; each view keeps its own keys.
  useEffect(() => {
    if (!config) return;
    setQuery("group", group === config.site.defaultGroup ? null : group);
    setQuery("repo", repo || null);
    setQuery("view", shownView === landing ? null : shownView);
  }, [config, group, repo, shownView, landing, visit]);

  // A link can name a panel; Back and Forward can too.
  useEffect(() => {
    if (!config) return;
    setPanel(linkedPanel(config));
    return onPopState((moved) => {
      setPanel(linkedPanel(config));
      if (!moved) return;
      setView(linkedView());
      setGroup(readQuery("group"));
      setRepo(readQuery("repo") ?? "");
      setVisit((n) => n + 1);
    });
  }, [config]);

  const go = useCallback((v: View, params: Record<string, string> = {}) => {
    pushUrl(viewUrl(v, params));
    setView(v);
    if (params.group) setGroup(params.group);
    setPanel(null);
    setVisit((n) => n + 1);
    window.scrollTo({ top: 0 });
  }, []);

  const open = useCallback(
    (p: NonNullable<Panel>, list: string[] = []) => {
      if (!config) return;
      setPanel((cur) => {
        if (!cur) opener.current = document.activeElement;
        return p;
      });
      setPanelList(list);
      openPanelUrl(...panelKeyValue(p, config), "push");
    },
    [config],
  );
  const step = useCallback(
    (id: string) => {
      if (!config || !panel || !("id" in panel)) return;
      const p = { ...panel, id };
      setPanel(p);
      openPanelUrl(...panelKeyValue(p, config), "replace");
    },
    [config, panel],
  );
  // Closing undoes the entries that opening pushed, so Back afterwards leaves
  // the list rather than reopening the panel.
  const closePanel = useCallback(() => {
    const depth = panelDepth();
    setPanel(null);
    if (depth > 0) window.history.go(-depth);
    else dropPanelUrl();
  }, []);
  useEffect(() => {
    if (panel || !opener.current) return;
    if (opener.current.isConnected) (opener.current as HTMLElement).focus?.({ preventScroll: true });
    opener.current = null;
  }, [panel]);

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
            open,
            hrefFor: (p) => panelUrl(...panelKeyValue(p, config)),
            go,
            filterSlot,
          }
        : null,
    [data, config, site, group, repo, open, go, filterSlot],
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
  const daysOff = daysOffText(config.calendar);
  const stale = now - Date.parse(site.generatedAt) > STALE_MS;
  const reloadError = loadError ?? data.boardError;

  return (
    <DeskContext.Provider value={desk}>
      <GroupChangesProvider config={config} host={site.host}>
        <main className="min-h-screen px-4 sm:px-6 pb-24 max-w-7xl mx-auto">
          {/* One row on a wide screen; on a phone the tabs scroll under the title. */}
          <header className="-mx-4 sm:-mx-6 px-4 sm:px-6 mb-7 bg-panel border-b border-border flex flex-wrap items-center gap-x-2 sm:gap-x-3">
            <strong className="py-3 sm:mr-2 text-[15px] sm:text-base font-semibold">{config.site.title}</strong>
            <nav className="order-last lg:order-none w-full lg:w-auto lg:flex-1 -mx-2 lg:mx-0 flex overflow-x-auto no-scrollbar" aria-label="Views">
              {views.map((v) => (
                <ViewLink
                  key={v.key}
                  view={v.key}
                  current={shownView === v.key}
                  className={`shrink-0 px-2.5 py-2.5 lg:py-4 text-sm border-b-2 focus-visible:-outline-offset-2 ${
                    shownView === v.key ? "border-fg text-fg font-semibold" : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {v.label}
                </ViewLink>
              ))}
            </nav>
            <div className="ml-auto py-1.5 flex items-center gap-2 min-w-0">
              <span className="hidden sm:inline text-xs text-muted whitespace-nowrap" title={new Date(site.generatedAt).toLocaleString()}>
                Synced {formatRelative(site.generatedAt)}
              </span>
              <div ref={setFilterSlot} className="contents" />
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
            <ViewComponent key={`${shownView}${visit}`} />
          </Suspense>

          <footer className="mt-10 pt-4 border-t border-border text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Times are in business days ({config.calendar.timezone}){daysOff && `, leaving out ${daysOff}`}.
              {config.groups.length > 0 && " Groups come from the member lists in the config."}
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

          <Panels panel={panel} list={panelList} onStep={step} onClose={closePanel} />
          <ChangesBar hidden={panel !== null} />
        </main>
      </GroupChangesProvider>
    </DeskContext.Provider>
  );
}
