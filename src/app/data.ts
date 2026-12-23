// Loads the published data files and derives everything the views show.
//
// manifest.json (a content hash per file) is re-read every few minutes; each
// file is fetched as `file?v=<hash>`, so it's only downloaded again when it
// changed, a reload never mixes files from two syncs, and the browser cache
// can keep it. config.json comes first (it says which subjects exist), then
// the PR board; the rest load when a view that shows them asks (`need`), so
// the landing view never waits on them. Wait times are re-derived every
// minute, so they keep ticking between syncs.

import { useCallback, useEffect, useMemo, useState } from "react";
import { CONFIG_FILE_VERSION, type PublishedConfig } from "../core/published";
import { derivePr, type DerivedPr } from "../subjects/pulls/derive";
import { HISTORY_VERSION, SNAPSHOT_VERSION, type HistoryFile, type Snapshot } from "../subjects/pulls/files";
import { deriveIssues, type IssueItem } from "../subjects/issues/derive";
import { ISSUE_BOARD_VERSION, ISSUE_HISTORY_VERSION, type IssueBoard, type IssueHistoryFile } from "../subjects/issues/files";
import { deriveDiscussions, type DiscussionItem } from "../subjects/discussions/derive";
import { DISCUSSION_BOARD_VERSION, type DiscussionBoard } from "../subjects/discussions/files";
import { OVERVIEW_VERSION, type OverviewFile } from "../subjects/overview-file";

const BASE = `${import.meta.env.BASE_URL}data/`;
// Pages caches for ~10 minutes; re-reading more often buys nothing.
const RELOAD_MS = 5 * 60_000;

type Manifest = { version: 1; generatedAt: string; files: Record<string, string> };

const unfinished = (h: HistoryFile | IssueHistoryFile | null) => !!h && Object.values(h.repos).some((r) => !r.backfilled);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// One data file: fetched when `on`, and again whenever its hash in the
// manifest changes. Without a manifest (an older deploy) it's re-read on
// every `tick`, revalidating with the server.
function useFile<T extends { version: number }>(
  file: string,
  version: number,
  what: string,
  on: boolean,
  manifest: Manifest | null | undefined,
  tick: number,
): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hash = manifest?.files[file];
  // undefined: the manifest hasn't been read yet.
  const key = manifest === undefined ? undefined : manifest ? hash ?? "missing" : `tick${tick}`;
  useEffect(() => {
    if (!on || key === undefined) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch(BASE + file + (hash ? `?v=${hash}` : ""), hash ? undefined : { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status === 404 ? `no ${what} yet — it's written by the next sync` : `HTTP ${r.status}`);
        const j = (await r.json()) as T;
        if (j.version !== version) throw new Error(`${what} was written by a different version of the desk`);
        if (live) {
          setData(j);
          setError(null);
        }
      } catch (e) {
        if (live) setError(message(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [on, key, file, hash, version, what]);
  return { data, error };
}

export type Need = "history" | "issues" | "discussions" | "overview";

export type DeskData = {
  site: PublishedConfig | null;
  loadError: string | null;
  board: Snapshot | null;
  boardError: string | null;
  now: number;
  prs: DerivedPr[];
  history: HistoryFile | null;
  historyError: string | null;
  issueBoard: IssueBoard | null;
  issueError: string | null;
  // Open and closed; empty until the issue files load.
  issues: IssueItem[];
  issuesLoaded: boolean;
  // Closed issues are in too (or failed to load).
  issueHistoryLoaded: boolean;
  // Old merged PRs or closed issues are still being collected (first syncs).
  backfilling: { pulls: boolean; issues: boolean };
  discussionBoard: DiscussionBoard | null;
  discussionError: string | null;
  discussions: DiscussionItem[];
  // Discussions are only judged once the issues are in (an Idea's link must
  // be a known issue), so this waits for both.
  discussionsLoaded: boolean;
  overview: OverviewFile | null;
  overviewError: string | null;
  need: (what: Need[]) => void;
};

export function useDeskData(): DeskData {
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  // undefined until first read; null when there's none.
  const [manifest, setManifest] = useState<Manifest | null | undefined>(undefined);
  const [wanted, setWanted] = useState<Record<Need, boolean>>({ history: false, issues: false, discussions: false, overview: false });

  useEffect(() => {
    const read = async () => {
      try {
        const r = await fetch(`${BASE}manifest.json`, { cache: "no-cache" });
        const m = r.ok ? ((await r.json()) as Manifest) : null;
        // Keep the same object while nothing changed, so nothing re-renders.
        setManifest((cur) => (cur && m && JSON.stringify(cur.files) === JSON.stringify(m.files) ? cur : m?.version === 1 ? m : null));
      } catch {
        setManifest((cur) => (cur === undefined ? null : cur));
      }
      setTick((t) => t + 1);
    };
    void read();
    const reload = window.setInterval(() => document.visibilityState === "visible" && void read(), RELOAD_MS);
    // Wait times are computed here, so tick them forward between syncs.
    const clock = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.clearInterval(reload);
      window.clearInterval(clock);
    };
  }, []);

  const siteFile = useFile<PublishedConfig>("config.json", CONFIG_FILE_VERSION, "data", true, manifest, tick);
  const config = siteFile.data?.config ?? null;
  const pullsOn = !!config && config.pulls !== false;
  const issuesOn = !!config?.issues;
  const discussionsOn = !!config?.discussions;

  const boardFile = useFile<Snapshot>("pr-board.json", SNAPSHOT_VERSION, "pull request data", pullsOn, manifest, tick);
  const historyFile = useFile<HistoryFile>("history.json", HISTORY_VERSION, "history", wanted.history && pullsOn, manifest, tick);
  const issueBoardFile = useFile<IssueBoard>("issue-board.json", ISSUE_BOARD_VERSION, "issue data", wanted.issues && issuesOn, manifest, tick);
  // Closed issues only feed the closed chips and the medians; open issues
  // still show without them.
  const issueHistoryFile = useFile<IssueHistoryFile>("issue-history.json", ISSUE_HISTORY_VERSION, "issue history", wanted.issues && issuesOn, manifest, tick);
  const discussionFile = useFile<DiscussionBoard>("discussion-board.json", DISCUSSION_BOARD_VERSION, "discussion data", wanted.discussions && discussionsOn, manifest, tick);
  const overviewFile = useFile<OverviewFile>("overview.json", OVERVIEW_VERSION, "overview data", wanted.overview && !!config, manifest, tick);

  const need = useCallback((what: Need[]) => {
    setWanted((w) => {
      // Discussions also need issues, to tell an Idea's issue from a PR.
      const all = what.includes("discussions") ? [...what, "issues" as const] : what;
      if (all.every((k) => w[k])) return w;
      const next = { ...w };
      for (const k of all) next[k] = true;
      return next;
    });
  }, []);

  const snap = boardFile.data;
  const issueBoard = issueBoardFile.data;
  const issueHistory = issueHistoryFile.data;
  const discussionBoard = discussionFile.data;
  const prs = useMemo(() => (snap && config ? snap.open.map((p) => derivePr(p, { now, config })) : []), [snap, config, now]);
  const issues = useMemo(
    () => (config?.issues && issueBoard ? deriveIssues(issueBoard, issueHistory, config, now) : []),
    [config, issueBoard, issueHistory, now],
  );
  const issueById = useMemo(() => new Map<string, IssueItem>(issues.map((i) => [i.id, i])), [issues]);
  const discussions = useMemo(
    () => (config ? deriveDiscussions(discussionBoard, config, config.issues ? issueById : null, now) : []),
    [config, discussionBoard, issueById, now],
  );

  const loadError = siteFile.error
    ? siteFile.error.startsWith("no data")
      ? "No data yet — the first sync hasn't run."
      : siteFile.error
    : null;

  return {
    site: siteFile.data,
    loadError,
    board: snap,
    boardError: boardFile.error,
    now,
    prs,
    history: historyFile.data,
    historyError: historyFile.error,
    issueBoard,
    issueError: issueBoardFile.error,
    issues,
    issuesLoaded: !!issueBoard,
    issueHistoryLoaded: !!issueHistory || !!issueHistoryFile.error,
    backfilling: { pulls: unfinished(historyFile.data), issues: unfinished(issueHistory) },
    discussionBoard,
    discussionError: discussionFile.error,
    discussions,
    discussionsLoaded: !!discussionBoard && (!issuesOn || !!issueBoard || !!issueBoardFile.error),
    overview: overviewFile.data,
    overviewError: overviewFile.error,
    need,
  };
}
