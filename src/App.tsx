import { useCallback, useEffect, useMemo, useState } from "react";
import {
  COMMUNITY,
  STAGE_HINTS,
  STAGE_LABELS,
  STAGE_ORDER,
  classifyAuthor,
  derivePr,
  groupLabel,
  type DerivedPr,
  type Stage,
} from "./lib/derive";
import {
  HISTORY_VERSION,
  ISSUE_BOARD_VERSION,
  ISSUE_HISTORY_VERSION,
  SNAPSHOT_VERSION,
  type HistoryFile,
  type IssueBoard,
  type IssueHistoryFile,
  type Snapshot,
  DISCUSSION_BOARD_VERSION,
  type DiscussionBoard,
} from "./lib/snapshot";
import { KIND_TABS, deriveIssues, type IssueItem, type KindTab } from "./lib/issues";
import { deriveDiscussions } from "./lib/discussions";
import { listPeople } from "./lib/people";
import { computeTrends, type MonthPr } from "./lib/trends";
import { ThemeToggle } from "./components/ThemeToggle";
import { Queue, type QueueSection } from "./components/Queue";
import { Drawer } from "./components/Drawer";
import { TREND_SUBJECTS, TrendSubjectTabs, Trends, trendSubjects, type TrendSubject } from "./components/Trends";
import { People, PersonDrawer } from "./components/People";
import { MergedDrawer } from "./components/MergedDrawer";
import { ChangesBar, GroupChangesProvider } from "./components/Groups";
import { ISSUE_SORTS, IssueKindTabs, Issues, type IssueSort } from "./components/Issues";
import { IssueDrawer } from "./components/IssueDrawer";
import { CategoryTabs, Discussions } from "./components/Discussions";
import { DiscussionDrawer } from "./components/DiscussionDrawer";
import { STAGE_TONE, TONE_CLASSES, formatHours, formatRelative, formatSpan, reviewSide } from "./components/Parts";

type View = "queue" | "issues" | "discussions" | "trends" | "people";
const VIEWS: { key: View; label: string }[] = [
  { key: "queue", label: "PRs" },
  { key: "issues", label: "Issues" },
  { key: "discussions", label: "Discussions" },
  { key: "trends", label: "Trends" },
  { key: "people", label: "People" },
];
// One side panel at a time; drawers link to each other (PR → author → their PRs).
type Panel =
  | { kind: "pr"; id: string }
  | { kind: "merged"; pr: MonthPr }
  | { kind: "person"; login: string }
  | { kind: "issue"; id: string }
  | { kind: "discussion"; id: string }
  | null;
const ALL = "all";
const DATA_URL = `${import.meta.env.BASE_URL}data/pr-board.json`;
const HISTORY_URL = `${import.meta.env.BASE_URL}data/history.json`;
const ISSUE_BOARD_URL = `${import.meta.env.BASE_URL}data/issue-board.json`;
const ISSUE_HISTORY_URL = `${import.meta.env.BASE_URL}data/issue-history.json`;
const DISCUSSION_BOARD_URL = `${import.meta.env.BASE_URL}data/discussion-board.json`;
// Pages caches for ~10 minutes; re-reading more often buys nothing.
const RELOAD_MS = 5 * 60_000;
// Past this, the scheduled sync has probably stopped (GitHub pauses
// schedules on inactive repos) — say so instead of showing stale data quietly.
const STALE_MS = 3 * 60 * 60_000;

const SLA_RANK = { breach: 0, warn: 1, ok: 2 } as const;

// Most urgent first: past-target before near-target, then longest wait.
function byUrgency(a: DerivedPr, b: DerivedPr): number {
  const ra = a.sla ? SLA_RANK[a.sla] : 3;
  const rb = b.sla ? SLA_RANK[b.sla] : 3;
  if (ra !== rb) return ra - rb;
  return (b.waitingDays ?? 0) - (a.waitingDays ?? 0);
}

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function readQuery(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

export function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const q0 = readQuery();
  const [group, setGroup] = useState<string | null>(q0.get("group"));
  const [repo, setRepo] = useState<string>(q0.get("repo") ?? "");
  const [stage, setStage] = useState<Stage | null>(() => {
    const s = q0.get("stage");
    return s && (STAGE_ORDER as string[]).includes(s) ? (s as Stage) : null;
  });
  const [view, setView] = useState<View>(() => {
    const v = readQuery().get("view") ?? readPref("prdesk.view");
    // "board" was a view until it was dropped; old links fall back to the queue.
    return v === "trends" || v === "people" || v === "issues" || v === "discussions" ? v : "queue";
  });
  const [issueBoard, setIssueBoard] = useState<IssueBoard | null>(null);
  const [issueHistory, setIssueHistory] = useState<IssueHistoryFile | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issuesWanted, setIssuesWanted] = useState(false);
  const [kindTab, setKindTab] = useState<KindTab>(() => {
    const k = q0.get("kind") ?? readPref("prdesk.kind");
    return KIND_TABS.some((t) => t.key === k) ? (k as KindTab) : "bug";
  });
  const [outcome, setOutcome] = useState<string | null>(q0.get("outcome"));
  const [issueSort, setIssueSort] = useState<IssueSort>(() => {
    const v = q0.get("sort");
    return ISSUE_SORTS.some((s) => s.key === v) ? (v as IssueSort) : "oldest";
  });
  const [issuePage, setIssuePage] = useState(() => Math.max(1, Number(q0.get("page")) || 1));
  const [issueSearch, setIssueSearch] = useState("");
  const [discussionBoard, setDiscussionBoard] = useState<DiscussionBoard | null>(null);
  const [discussionError, setDiscussionError] = useState<string | null>(null);
  const [discussionsWanted, setDiscussionsWanted] = useState(false);
  const [category, setCategory] = useState<string | null>(q0.get("category"));
  const [trendSubject, setTrendSubject] = useState<TrendSubject>(() => {
    const v = q0.get("subject");
    return TREND_SUBJECTS.some((s) => s.key === v) ? (v as TrendSubject) : "prs";
  });
  const [history, setHistory] = useState<HistoryFile | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [showDrafts, setShowDrafts] = useState(false);
  const [reviewer, setReviewer] = useState(q0.get("reviewer") ?? readPref("prdesk.reviewer") ?? "");
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<Panel>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(DATA_URL, { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status === 404 ? "No data yet — the first sync hasn't run." : `HTTP ${r.status}`);
      const j = (await r.json()) as Snapshot;
      if (j.version !== SNAPSHOT_VERSION) throw new Error("Data was written by a different version of pr-desk.");
      setSnap(j);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e?.message ?? String(e));
    }
    // The full merged history is a separate, larger file; it only feeds the
    // Trends view and one tile, so it never delays the queue.
    try {
      const r = await fetch(HISTORY_URL, { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status === 404 ? "no history yet — it's written by the next sync" : `HTTP ${r.status}`);
      const h = (await r.json()) as HistoryFile;
      if (h.version !== HISTORY_VERSION) throw new Error("history was written by a different version of pr-desk");
      setHistory(h);
      setHistoryError(null);
    } catch (e: any) {
      setHistoryError(e?.message ?? String(e));
    }
  }, []);

  // Issues are a separate pair of files, fetched only once the Issues view
  // has been opened, so the PR queue never waits on them.
  const loadIssues = useCallback(async () => {
    try {
      const [b, h] = await Promise.all([
        fetch(ISSUE_BOARD_URL, { cache: "no-cache" }),
        fetch(ISSUE_HISTORY_URL, { cache: "no-cache" }),
      ]);
      if (!b.ok) throw new Error(b.status === 404 ? "no issue data yet — it's written by the next sync" : `HTTP ${b.status}`);
      const board = (await b.json()) as IssueBoard;
      if (board.version !== ISSUE_BOARD_VERSION) throw new Error("issue data was written by a different version of pr-desk");
      setIssueBoard(board);
      // Closed issues only feed the closed chips and the medians; open
      // issues still show without them.
      const hist = h.ok ? ((await h.json()) as IssueHistoryFile) : null;
      setIssueHistory(hist?.version === ISSUE_HISTORY_VERSION ? hist : null);
      setIssueError(null);
    } catch (e: any) {
      setIssueError(e?.message ?? String(e));
    }
  }, []);

  const loadDiscussions = useCallback(async () => {
    try {
      const r = await fetch(DISCUSSION_BOARD_URL, { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status === 404 ? "no discussion data yet — it's written by the next sync" : `HTTP ${r.status}`);
      const board = (await r.json()) as DiscussionBoard;
      if (board.version !== DISCUSSION_BOARD_VERSION) throw new Error("discussion data was written by a different version of pr-desk");
      setDiscussionBoard(board);
      setDiscussionError(null);
    } catch (e: any) {
      setDiscussionError(e?.message ?? String(e));
    }
  }, []);

  const issuesOn = !!snap?.config.issues;
  const discussionsOn = !!snap?.config.discussions;
  useEffect(() => {
    if (!snap) return;
    // An old link to a view this desk doesn't have falls back to the queue.
    if ((view === "issues" && !issuesOn) || (view === "discussions" && !discussionsOn)) return setView("queue");
    // Load the issue and discussion files only where they're shown: their own
    // views, their Trends subjects, and People (counts and panel lists).
    // Discussions also need issues, to tell an Idea's issue from a PR.
    const subject = view === "trends" ? trendSubject : null;
    const needDiscussions = view === "discussions" || subject === "discussions" || view === "people";
    const needIssues = view === "issues" || subject === "issues" || needDiscussions;
    if (needIssues && issuesOn) setIssuesWanted(true);
    if (needDiscussions && discussionsOn) setDiscussionsWanted(true);
  }, [view, trendSubject, issuesOn, discussionsOn, snap]);

  useEffect(() => {
    if (!discussionsWanted) return;
    void loadDiscussions();
    const reload = window.setInterval(() => document.visibilityState === "visible" && void loadDiscussions(), RELOAD_MS);
    return () => window.clearInterval(reload);
  }, [discussionsWanted, loadDiscussions]);

  useEffect(() => {
    if (!issuesWanted) return;
    void loadIssues();
    const reload = window.setInterval(() => document.visibilityState === "visible" && void loadIssues(), RELOAD_MS);
    return () => window.clearInterval(reload);
  }, [issuesWanted, loadIssues]);

  useEffect(() => {
    void load();
    const reload = window.setInterval(() => document.visibilityState === "visible" && void load(), RELOAD_MS);
    // Wait times are computed here, so tick them forward between syncs.
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.clearInterval(reload);
      window.clearInterval(tick);
    };
  }, [load]);

  const config = snap?.config ?? null;
  const activeGroup = group ?? config?.defaultView ?? COMMUNITY;
  const categories = useMemo(() => Object.keys(config?.discussions?.categories ?? {}), [config]);
  const activeCategory = category && categories.includes(category) ? category : categories[0] ?? "";

  useEffect(() => {
    if (config) document.title = config.title;
  }, [config]);

  // Keep filters in the URL so a view (e.g. "my queue") can be bookmarked.
  useEffect(() => {
    if (!config) return;
    const q = readQuery();
    const set = (k: string, v: string | null) => (v ? q.set(k, v) : q.delete(k));
    set("group", activeGroup === config.defaultView ? null : activeGroup);
    set("stage", stage);
    set("repo", repo || null);
    set("reviewer", reviewer || null);
    set("view", view === "queue" ? null : view);
    const issues = view === "issues" && !!config.issues;
    const discussions = view === "discussions" && !!config.discussions;
    const listed = issues || discussions;
    set("kind", issues ? kindTab : null);
    set("category", discussions ? activeCategory : null);
    const subjectOn = trendSubjects(config).some((x) => x.key === trendSubject);
    set("subject", view === "trends" && subjectOn && trendSubject !== "prs" ? trendSubject : null);
    set("outcome", listed ? outcome : null);
    set("sort", listed && issueSort !== "oldest" ? issueSort : null);
    set("page", listed && issuePage > 1 ? String(issuePage) : null);
    const qs = q.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [config, activeGroup, stage, repo, reviewer, view, kindTab, activeCategory, outcome, issueSort, issuePage, trendSubject]);

  const derived = useMemo(() => {
    if (!snap) return [] as DerivedPr[];
    const ctx = { now, config: snap.config };
    return snap.open.map((p) => derivePr(p, ctx));
  }, [snap, now]);

  // Recent first-response figures for the tile, from the full history.
  const recent = useMemo(
    () => (history && snap ? computeTrends(history, snap.config, now, "90d", repo || null) : null),
    [history, snap, now, repo],
  );

  const issues = useMemo(
    () => (snap?.config.issues && issueBoard ? deriveIssues(issueBoard, issueHistory, snap.config, now) : []),
    [snap, issueBoard, issueHistory, now],
  );
  const issuesInRepo = useMemo(() => issues.filter((i) => !repo || i.repo === repo), [issues, repo]);
  const issuesInScope = useMemo(
    () => issuesInRepo.filter((i) => i.tab === kindTab && (activeGroup === ALL || i.group === activeGroup)),
    [issuesInRepo, kindTab, activeGroup],
  );

  const issueById = useMemo(() => new Map<string, IssueItem>(issues.map((i) => [i.id, i])), [issues]);
  const discussions = useMemo(
    // With issues tracked, Ideas are only judged once the issues are in.
    () => (snap ? deriveDiscussions(discussionBoard, snap.config, snap.config.issues ? issueById : null, now) : []),
    [snap, discussionBoard, issueById, now],
  );
  const discussionsInRepo = useMemo(() => discussions.filter((d) => !repo || d.repo === repo), [discussions, repo]);
  const discussionsInScope = useMemo(
    () => discussionsInRepo.filter((d) => d.category === activeCategory && (activeGroup === ALL || d.group === activeGroup)),
    [discussionsInRepo, activeCategory, activeGroup],
  );

  const labelOf = useCallback((key: string) => (config ? groupLabel(config, key) : key), [config]);
  const tabs = useMemo(
    () => {
      if (!config) return [];
      const groups = [{ key: COMMUNITY, label: config.community.label }, ...config.groups.map((g) => ({ key: g.key, label: g.label }))];
      // People shows one group at a time: an "All" list mixed everyone together and read as a different page.
      return view === "people" ? groups : [...groups, { key: ALL, label: "All" }];
    },
    [config, view],
  );
  // On People, "All" (from another view or an old link) shows the default group instead.
  const peopleGroup =
    activeGroup !== ALL ? activeGroup : config && config.defaultView !== ALL ? config.defaultView : COMMUNITY;
  const shownGroup = view === "people" ? peopleGroup : activeGroup;
  const multiRepo = (config?.repos.length ?? 0) > 1;

  const inScope = useMemo(
    () => derived.filter((p) => (activeGroup === ALL || p.group === activeGroup) && (!repo || p.repo === repo)),
    [derived, activeGroup, repo],
  );

  const reviewerOptions = useMemo(() => {
    const s = new Set<string>();
    for (const p of inScope) for (const l of reviewSide(p)) s.add(l);
    if (reviewer) s.add(reviewer);
    return Array.from(s).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [inScope, reviewer]);

  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase();
    const rl = reviewer.toLowerCase();
    return inScope.filter((p) => {
      if (!showDrafts && p.stage === "draft") return false;
      // Reviewer filter includes pending requests, so "my queue" also finds
      // PRs I've been asked to look at but haven't yet.
      if (rl && !reviewSide(p).some((l) => l.toLowerCase() === rl)) return false;
      if (text) {
        const hay = `#${p.number} ${p.title} ${p.author} ${p.repo} ${p.labels.map((l) => l.name).join(" ")}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
  }, [inScope, showDrafts, reviewer, search]);

  const byStage = useMemo(() => {
    const m = new Map<Stage, DerivedPr[]>();
    for (const s of [...STAGE_ORDER, "draft" as Stage]) m.set(s, []);
    for (const p of filtered) m.get(p.stage)!.push(p);
    for (const list of m.values()) list.sort(byUrgency);
    return m;
  }, [filtered]);

  const people = useMemo(
    () =>
      snap
        ? listPeople(
            snap.config,
            history,
            derived,
            repo || null,
            issueBoard ? issuesInRepo : null,
            discussionBoard ? discussionsInRepo : null,
          )
        : [],
    [snap, history, derived, repo, issueBoard, issuesInRepo, discussionBoard, discussionsInRepo],
  );

  const tabCounts = useMemo(() => {
    if (view === "people") {
      const c: Record<string, number> = { [ALL]: people.length };
      for (const p of people) c[p.group] = (c[p.group] ?? 0) + 1;
      return c;
    }
    // Trends counts what's open in its subject, like the matching view.
    const subject = view === "trends" ? trendSubject : null;
    if (subject === "issues" || subject === "discussions") {
      const c: Record<string, number> = { [ALL]: 0 };
      for (const x of subject === "issues" ? issuesInRepo : discussionsInRepo) {
        if (!x.open) continue;
        c[ALL]++;
        c[x.group] = (c[x.group] ?? 0) + 1;
      }
      return c;
    }
    if (view === "issues") {
      const c: Record<string, number> = { [ALL]: 0 };
      for (const i of issuesInRepo) {
        if (!i.open || i.tab !== kindTab) continue;
        c[ALL]++;
        c[i.group] = (c[i.group] ?? 0) + 1;
      }
      return c;
    }
    if (view === "discussions") {
      const c: Record<string, number> = { [ALL]: 0 };
      for (const d of discussionsInRepo) {
        if (!d.open || d.category !== activeCategory) continue;
        c[ALL]++;
        c[d.group] = (c[d.group] ?? 0) + 1;
      }
      return c;
    }
    const c: Record<string, number> = { [ALL]: 0 };
    for (const p of derived) {
      if (p.stage === "draft" || (repo && p.repo !== repo)) continue;
      c[ALL]++;
      c[p.group] = (c[p.group] ?? 0) + 1;
    }
    return c;
  }, [derived, repo, view, people, issuesInRepo, kindTab, discussionsInRepo, activeCategory, trendSubject]);

  const kpis = useMemo(() => {
    const active = inScope.filter((p) => p.stage !== "draft");
    const onUs = active.filter((p) => p.onUs);
    return {
      onUs: onUs.length,
      breach: active.filter((p) => p.sla === "breach").length,
      approvedConflict: active.filter((p) => p.stage === "approved_conflict").length,
      oldest: onUs.reduce<number | null>((m, p) => Math.max(m ?? 0, p.waitingBusinessDays ?? 0), null),
    };
  }, [inScope]);

  const sections: QueueSection[] = useMemo(() => {
    if (stage) {
      return [{ key: stage, title: STAGE_LABELS[stage], hint: STAGE_HINTS[stage], tone: stage === "approved_conflict" ? "danger" : undefined, prs: byStage.get(stage) ?? [] }];
    }
    const active = filtered.filter((p) => p.stage !== "draft");
    return [
      {
        key: "approved_conflict",
        title: "Approved · conflicts",
        hint: "Approved work blocked only by conflicts. Rebase it ourselves where maintainers can edit",
        tone: "danger" as const,
        prs: byStage.get("approved_conflict") ?? [],
      },
      {
        key: "on_us",
        title: "Waiting on us",
        hint: "New, updated since the last review, or approved and ready to merge",
        prs: active.filter((p) => p.onUs && p.stage !== "approved_conflict").sort(byUrgency),
      },
      {
        key: "on_author",
        title: "Waiting on author",
        hint: "Changes requested or conflicts to resolve",
        prs: active.filter((p) => !p.onUs && p.stage !== "approved_conflict").sort(byUrgency),
      },
      ...(showDrafts ? [{ key: "draft", title: "Drafts", prs: byStage.get("draft") ?? [] }] : []),
    ];
  }, [stage, filtered, byStage, showDrafts]);

  const switchView = (v: View) => {
    setView(v);
    writePref("prdesk.view", v);
    // Outcome, page and search belong to the list being left.
    setOutcome(null);
    setIssuePage(1);
    setIssueSearch("");
    window.scrollTo({ top: 0 });
  };
  const chooseCategory = (c: string) => {
    setCategory(c);
    setOutcome(null);
    setIssuePage(1);
  };

  const chooseKind = (k: KindTab) => {
    setKindTab(k);
    writePref("prdesk.kind", k);
    setOutcome(null);
    setIssuePage(1);
  };
  const chooseGroup = (g: string) => {
    setGroup(g);
    setIssuePage(1);
  };
  const views = VIEWS.filter(
    (v) => (v.key !== "issues" || snap?.config.issues) && (v.key !== "discussions" || snap?.config.discussions),
  );
  const openDiscussion = panel?.kind === "discussion" ? discussions.find((d) => d.id === panel.id) ?? null : null;
  const openIssue = panel?.kind === "issue" ? issues.find((i) => i.id === panel.id) ?? null : null;
  const openPrIds = useMemo(() => new Set(derived.map((p) => p.id)), [derived]);

  const openPr = panel?.kind === "pr" ? derived.find((p) => p.id === panel.id) ?? null : null;
  // Someone outside the repo filter isn't in `people`; still show them.
  const openPerson =
    panel?.kind === "person" && snap
      ? people.find((p) => p.login.toLowerCase() === panel.login.toLowerCase()) ?? {
          login: panel.login,
          ...classifyAuthor(panel.login, snap.config),
          open: 0,
          merged: 0,
          openIssues: 0,
          issues: 0,
          discussions: 0,
          lastActiveAt: null,
        }
      : null;
  const showPerson = (login: string) => setPanel({ kind: "person", login });
  const closePanel = useCallback(() => setPanel(null), []);
  const stats = recent?.byGroup[activeGroup === ALL ? "all" : activeGroup];
  const configUrl = snap?.host ? `https://github.com/${snap.host}/edit/main/pr-desk.config.json` : null;
  const stale = snap ? now - Date.parse(snap.generatedAt) > STALE_MS : false;

  if (!snap) {
    return (
      <main className="min-h-screen px-6 py-16 max-w-xl mx-auto text-center">
        <h1 className="text-xl font-semibold">PR desk</h1>
        <p className="text-sm text-muted mt-2">{loadError ?? "Loading pull requests…"}</p>
      </main>
    );
  }

  return (
    <GroupChangesProvider config={snap.config} host={snap.host}>
    <main className="min-h-screen px-4 sm:px-6 pt-6 pb-24 max-w-7xl mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{snap.config.title}</h1>
          <p className="text-sm text-muted mt-0.5">
            {snap.config.description ?? "Open pull requests by whose turn it is"}
          </p>
          <p className="text-xs text-muted mt-1 flex flex-wrap gap-x-3">
            {snap.config.repos.map((r) => (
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
                aria-pressed={view === v.key}
                className={`px-3 py-1.5 text-sm border-l border-border first:border-l-0 ${
                  view === v.key ? "bg-panel text-fg font-medium" : "text-muted hover:text-fg"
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

      {view === "issues" && snap.config.issues && <IssueKindTabs tab={kindTab} onTab={chooseKind} />}
      {view === "trends" && <TrendSubjectTabs config={snap.config} subject={trendSubject} onSubject={setTrendSubject} />}
      {view === "discussions" && snap.config.discussions && (
        <CategoryTabs categories={categories} category={activeCategory} onCategory={chooseCategory} />
      )}

      <nav className="flex flex-wrap items-center gap-1 mb-4" aria-label="Group">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => chooseGroup(t.key)}
            aria-pressed={shownGroup === t.key}
            className={`px-3 py-1.5 rounded text-sm border ${
              shownGroup === t.key ? "bg-panel border-muted text-fg font-medium" : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {t.label} <span className="text-muted font-normal">{tabCounts[t.key] ?? 0}</span>
          </button>
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {multiRepo && (
            <select
              value={repo}
              onChange={(e) => {
                setRepo(e.target.value);
                setIssuePage(1);
              }}
              aria-label="Repository"
              className="px-2 py-1.5 rounded border border-border bg-panel text-sm"
            >
              <option value="">All repositories</option>
              {snap.config.repos.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          )}
        </div>
      </nav>

      {view === "queue" && (
      <>
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <Kpi label="Waiting on us" value={String(kpis.onUs)} />
        <Kpi
          label="Past target"
          value={String(kpis.breach)}
          tone={kpis.breach > 0 ? "danger" : undefined}
          hint={`First review ${snap.config.targets.firstReviewDays}d · re-review ${snap.config.targets.reReviewDays}d · merge ${snap.config.targets.mergeDays}d (business days)`}
        />
        <Kpi
          label="Approved · conflicts"
          value={String(kpis.approvedConflict)}
          tone={kpis.approvedConflict > 0 ? "danger" : undefined}
          onClick={() => setStage(stage === "approved_conflict" ? null : "approved_conflict")}
        />
        <Kpi label="Longest wait on us" value={formatSpan(kpis.oldest)} sub="business days" />
        <Kpi
          label="First response · 90d"
          value={stats?.p90FirstResponseH != null ? `p90 ${formatHours(stats.p90FirstResponseH)}` : "—"}
          sub={stats ? `median ${formatHours(stats.medianFirstResponseH)} · ${stats.merged} merged PRs` : history ? "no merged PRs" : "loading…"}
          hint="Time from opening to the first review or comment by someone other than the author, for PRs merged in the last 90 days. See Trends for more."
          onClick={() => switchView("trends")}
        />
      </section>

      <section className="grid grid-cols-3 lg:grid-cols-6 gap-2 mb-4" aria-label="Stages">
        {STAGE_ORDER.map((s) => {
          const n = byStage.get(s)?.length ?? 0;
          const selected = stage === s;
          const urgent = s === "approved_conflict" && n > 0;
          return (
            <button
              key={s}
              onClick={() => setStage(selected ? null : s)}
              aria-pressed={selected}
              title={STAGE_HINTS[s]}
              className={`text-left rounded border px-3 py-2 transition-colors ${
                selected ? `${TONE_CLASSES[STAGE_TONE[s]]} ring-1 ring-current` : urgent ? TONE_CLASSES.danger : "bg-panel border-border hover:border-muted"
              }`}
            >
              <div className={`text-[11px] truncate ${selected || urgent ? "" : "text-muted"}`}>{STAGE_LABELS[s]}</div>
              <div className="text-xl font-semibold">{n}</div>
            </button>
          );
        })}
      </section>

      <section className="flex flex-wrap items-center gap-2 mb-4 text-sm">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by #, title, author, label"
          aria-label="Filter"
          className="px-2.5 py-1.5 rounded border border-border bg-panel w-64 max-w-full"
        />
        <label className="flex items-center gap-1.5 text-muted">
          Reviewer
          <select
            value={reviewer}
            onChange={(e) => {
              setReviewer(e.target.value);
              writePref("prdesk.reviewer", e.target.value);
            }}
            className="px-2 py-1.5 rounded border border-border bg-panel text-fg max-w-[180px]"
          >
            <option value="">Anyone</option>
            {reviewerOptions.map((l) => (
              <option key={l} value={l}>@{l}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-muted cursor-pointer">
          <input type="checkbox" checked={showDrafts} onChange={(e) => setShowDrafts(e.target.checked)} />
          Drafts ({inScope.filter((p) => p.stage === "draft").length})
        </label>
        {stage && (
          <button onClick={() => setStage(null)} className="text-xs text-muted hover:text-fg underline">
            Clear stage filter
          </button>
        )}
      </section>
      </>
      )}

      {view === "trends" ? (
        <Trends
          subject={trendSubject}
          history={history}
          error={historyError}
          config={snap.config}
          group={activeGroup}
          repo={repo || null}
          now={now}
          onOpenPr={(pr) => setPanel({ kind: "merged", pr })}
          issues={issueBoard ? issuesInRepo : null}
          issueBoard={issueBoard}
          issuesError={issueError}
          // Ideas need the issues in before they can be judged.
          discussions={discussionBoard && (!issuesOn || issueBoard || issueError) ? discussionsInRepo : null}
          discussionsError={discussionError}
          onOpenIssue={(id) => setPanel({ kind: "issue", id })}
          onOpenDiscussion={(id) => setPanel({ kind: "discussion", id })}
        />
      ) : view === "issues" && snap.config.issues ? (
        <Issues
          items={issuesInScope}
          board={issueBoard}
          config={snap.config}
          tab={kindTab}
          outcome={outcome}
          onOutcome={(o) => {
            setOutcome(o);
            setIssuePage(1);
          }}
          sort={issueSort}
          onSort={(s) => {
            setIssueSort(s);
            setIssuePage(1);
          }}
          page={issuePage}
          onPage={setIssuePage}
          search={issueSearch}
          onSearch={(s) => {
            setIssueSearch(s);
            setIssuePage(1);
          }}
          now={now}
          loading={!issueBoard && !issueError}
          error={issueError}
          groupLabel={labelOf}
          showGroup={activeGroup === ALL}
          showRepo={multiRepo}
          onOpen={(i) => setPanel({ kind: "issue", id: i.id })}
        />
      ) : view === "discussions" && snap.config.discussions ? (
        <Discussions
          items={discussionsInScope}
          config={snap.config}
          category={activeCategory}
          outcome={outcome}
          onOutcome={(o) => {
            setOutcome(o);
            setIssuePage(1);
          }}
          sort={issueSort}
          onSort={(s) => {
            setIssueSort(s);
            setIssuePage(1);
          }}
          page={issuePage}
          onPage={setIssuePage}
          search={issueSearch}
          onSearch={(s) => {
            setIssueSearch(s);
            setIssuePage(1);
          }}
          now={now}
          loading={!discussionBoard || (issuesOn && !issueBoard && !issueError)}
          error={discussionError}
          groupLabel={labelOf}
          showGroup={activeGroup === ALL}
          showRepo={multiRepo}
          onOpen={(d) => setPanel({ kind: "discussion", id: d.id })}
        />
      ) : view === "people" ? (
        <People
          people={people}
          config={snap.config}
          group={peopleGroup}
          issues={!issuesOn ? "off" : issueBoard ? "ready" : "loading"}
          discussions={!discussionsOn ? "off" : discussionBoard ? "ready" : "loading"}
          onOpen={showPerson}
        />
      ) : (
        <Queue sections={sections} groupLabel={labelOf} showGroup={activeGroup === ALL} showRepo={multiRepo} onOpen={(p) => setPanel({ kind: "pr", id: p.id })} />
      )}

      <footer className="mt-10 pt-4 border-t border-border text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
        <span>
          Waiting times are in business days ({snap.config.businessDays.timezone}). Groups come from the member lists in the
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

      {openDiscussion && (
        <DiscussionDrawer
          discussion={openDiscussion}
          onOpenIssue={(id) => setPanel({ kind: "issue", id })}
          onOpenPerson={showPerson}
          onClose={closePanel}
        />
      )}
      {openIssue && (
        <IssueDrawer
          issue={openIssue}
          board={issueBoard}
          config={snap.config}
          openPrIds={openPrIds}
          onOpenPr={(id) => setPanel({ kind: "pr", id })}
          onOpenPerson={showPerson}
          onClose={closePanel}
        />
      )}
      {openPr && <Drawer pr={openPr} onOpenPerson={showPerson} onClose={closePanel} />}
      {panel?.kind === "merged" && (
        <MergedDrawer pr={panel.pr} config={snap.config} onOpenPerson={showPerson} onClose={closePanel} />
      )}
      {openPerson && (
        <PersonDrawer
          person={openPerson}
          history={history}
          config={snap.config}
          openPrs={derived.filter((p) => p.author.toLowerCase() === openPerson.login.toLowerCase())}
          repo={repo || null}
          onOpenPr={(id) => setPanel({ kind: "pr", id })}
          onOpenMerged={(pr) => setPanel({ kind: "merged", pr })}
          issues={issueBoard ? issuesInRepo.filter((i) => i.author.toLowerCase() === openPerson.login.toLowerCase()) : null}
          discussions={discussionBoard ? discussionsInRepo.filter((d) => d.author.toLowerCase() === openPerson.login.toLowerCase()) : null}
          onOpenIssue={(id) => setPanel({ kind: "issue", id })}
          onOpenDiscussion={(id) => setPanel({ kind: "discussion", id })}
          onClose={closePanel}
        />
      )}
      <ChangesBar hidden={panel !== null} />
    </main>
    </GroupChangesProvider>
  );
}

function Kpi({
  label,
  value,
  sub,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  hint?: string;
  tone?: "danger";
  onClick?: () => void;
}) {
  const cls = `text-left rounded border px-3 py-2.5 ${tone === "danger" ? TONE_CLASSES.danger : "bg-panel border-border"} ${
    onClick ? "hover:border-muted cursor-pointer" : ""
  }`;
  const body = (
    <>
      <div className={`text-xs ${tone ? "" : "text-muted"}`}>{label}</div>
      <div className="text-2xl font-semibold mt-0.5">{value}</div>
      {sub && <div className={`text-xs mt-0.5 ${tone ? "" : "text-muted"}`}>{sub}</div>}
    </>
  );
  return onClick ? (
    <button onClick={onClick} title={hint} className={cls}>{body}</button>
  ) : (
    <div title={hint} className={cls}>{body}</div>
  );
}
