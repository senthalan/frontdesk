// Loads the published data files and derives everything the views show.
// config.json loads first (it says which subjects exist), then the PR board;
// history, issues and discussions load when a view that shows them asks
// (`need`), so the landing view never waits on them. Everything
// is re-read every few minutes and re-derived every minute, so wait times
// keep ticking between syncs.

import { useCallback, useEffect, useMemo, useState } from "react";
import { CONFIG_FILE_VERSION, type PublishedConfig } from "../core/published";
import { derivePr, type DerivedPr } from "../subjects/pulls/derive";
import { HISTORY_VERSION, SNAPSHOT_VERSION, type HistoryFile, type Snapshot } from "../subjects/pulls/files";
import { deriveIssues, type IssueItem } from "../subjects/issues/derive";
import { ISSUE_BOARD_VERSION, ISSUE_HISTORY_VERSION, type IssueBoard, type IssueHistoryFile } from "../subjects/issues/files";
import { deriveDiscussions, type DiscussionItem } from "../subjects/discussions/derive";
import { DISCUSSION_BOARD_VERSION, type DiscussionBoard } from "../subjects/discussions/files";

const BASE = `${import.meta.env.BASE_URL}data/`;
// Pages caches for ~10 minutes; re-reading more often buys nothing.
const RELOAD_MS = 5 * 60_000;

class DataError extends Error {}

async function fetchJson<T extends { version: number }>(file: string, version: number, what: string): Promise<T> {
  const r = await fetch(BASE + file, { cache: "no-cache" });
  if (!r.ok) throw new DataError(r.status === 404 ? `no ${what} yet — it's written by the next sync` : `HTTP ${r.status}`);
  const j = (await r.json()) as T;
  if (j.version !== version) throw new DataError(`${what} was written by a different version of the desk`);
  return j;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Runs `load` now and every RELOAD_MS while the page is visible, once `on`.
function usePeriodic(on: boolean, load: () => Promise<void>) {
  useEffect(() => {
    if (!on) return;
    void load();
    const t = window.setInterval(() => document.visibilityState === "visible" && void load(), RELOAD_MS);
    return () => window.clearInterval(t);
  }, [on, load]);
}

export type Need = "history" | "issues" | "discussions";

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
  discussionBoard: DiscussionBoard | null;
  discussionError: string | null;
  discussions: DiscussionItem[];
  // Discussions are only judged once the issues are in (an Idea's link must
  // be a known issue), so this waits for both.
  discussionsLoaded: boolean;
  need: (what: Need[]) => void;
};

export function useDeskData(): DeskData {
  const [site, setSite] = useState<PublishedConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [wanted, setWanted] = useState<Record<Need, boolean>>({ history: false, issues: false, discussions: false });
  const [history, setHistory] = useState<HistoryFile | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [issueBoard, setIssueBoard] = useState<IssueBoard | null>(null);
  const [issueHistory, setIssueHistory] = useState<IssueHistoryFile | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [discussionBoard, setDiscussionBoard] = useState<DiscussionBoard | null>(null);
  const [discussionError, setDiscussionError] = useState<string | null>(null);

  const loadSite = useCallback(async () => {
    try {
      setSite(await fetchJson<PublishedConfig>("config.json", CONFIG_FILE_VERSION, "data"));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof DataError && e.message.startsWith("no data") ? "No data yet — the first sync hasn't run." : message(e));
    }
  }, []);

  const loadBoard = useCallback(async () => {
    try {
      setSnap(await fetchJson<Snapshot>("pr-board.json", SNAPSHOT_VERSION, "pull request data"));
      setBoardError(null);
    } catch (e) {
      setBoardError(message(e));
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await fetchJson<HistoryFile>("history.json", HISTORY_VERSION, "history"));
      setHistoryError(null);
    } catch (e) {
      setHistoryError(message(e));
    }
  }, []);

  const loadIssues = useCallback(async () => {
    try {
      const [board, hist] = await Promise.all([
        fetchJson<IssueBoard>("issue-board.json", ISSUE_BOARD_VERSION, "issue data"),
        // Closed issues only feed the closed chips and the medians; open
        // issues still show without them.
        fetchJson<IssueHistoryFile>("issue-history.json", ISSUE_HISTORY_VERSION, "issue history").catch(() => null),
      ]);
      setIssueBoard(board);
      setIssueHistory(hist);
      setIssueError(null);
    } catch (e) {
      setIssueError(message(e));
    }
  }, []);

  const loadDiscussions = useCallback(async () => {
    try {
      setDiscussionBoard(await fetchJson<DiscussionBoard>("discussion-board.json", DISCUSSION_BOARD_VERSION, "discussion data"));
      setDiscussionError(null);
    } catch (e) {
      setDiscussionError(message(e));
    }
  }, []);

  const config = site?.config ?? null;
  const pullsOn = !!config && config.pulls !== false;
  const issuesOn = !!config?.issues;
  const discussionsOn = !!config?.discussions;

  usePeriodic(true, loadSite);
  usePeriodic(pullsOn, loadBoard);
  usePeriodic(wanted.history && pullsOn, loadHistory);
  usePeriodic(wanted.issues && issuesOn, loadIssues);
  usePeriodic(wanted.discussions && discussionsOn, loadDiscussions);

  useEffect(() => {
    // Wait times are computed here, so tick them forward between syncs.
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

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

  return {
    site,
    loadError,
    board: snap,
    boardError,
    now,
    prs,
    history,
    historyError,
    issueBoard,
    issueError,
    issues,
    issuesLoaded: !!issueBoard,
    discussionBoard,
    discussionError,
    discussions,
    discussionsLoaded: !!discussionBoard && (!issuesOn || !!issueBoard || !!issueError),
    need,
  };
}
