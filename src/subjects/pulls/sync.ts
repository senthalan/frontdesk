// Pull requests: open PR detail, every merged PR (history.json, extended each
// run) and conflict tracking carried between runs (state.json). Written to
// disk by cli/sync.ts.
//
// Cost per repo: ~1 + open/10 GraphQL calls for open PRs (~22 for 200 open),
// usually 1 for new merges, plus a one-time backfill of merged history
// (merged/50 calls).

import { isBot } from "../../core/bots";
import type { DeskConfig } from "../../core/config";
import { MERGE_HEADLINE } from "./derive";
import { HISTORY_VERSION, SNAPSHOT_VERSION, type HistoryFile, type HistoryRow, type RawPr, type RawPrEvent, type RepoHistory, type Snapshot, type SyncState } from "./files";
import { RATE, fetchByNumber, listOpen, runQuery, type Gql } from "../../../cli/github";

const DETAIL_BATCH = 10;
const CI_FIELD = "commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }";
// A run reuses unchanged PRs from the previous one, but refetches everything
// at least this often, as a safety net for changes GitHub doesn't reflect in
// updatedAt.
const FULL_EVERY_MS = 24 * 3_600_000;
const DAY_MS = 86_400_000;

const PR_FIELDS = `
  number title url createdAt updatedAt isDraft additions deletions
  mergeable reviewDecision maintainerCanModify
  author { login }
  labels(first: 10) { nodes { name color } }
  reviewRequests(first: 10) {
    nodes { requestedReviewer { __typename ... on User { login } ... on Team { slug } } }
  }
  latestOpinionatedReviews(first: 20) { nodes { state submittedAt author { login } } }
  ${CI_FIELD}
  timelineItems(last: 60, itemTypes: [PULL_REQUEST_COMMIT, HEAD_REF_FORCE_PUSHED_EVENT, PULL_REQUEST_REVIEW, ISSUE_COMMENT, READY_FOR_REVIEW_EVENT, REVIEW_DISMISSED_EVENT]) {
    nodes {
      __typename
      ... on PullRequestCommit { commit { committedDate messageHeadline parents { totalCount } } }
      ... on HeadRefForcePushedEvent { createdAt actor { login } }
      ... on PullRequestReview { submittedAt state author { login } }
      ... on IssueComment { createdAt author { login } }
      ... on ReadyForReviewEvent { createdAt }
      ... on ReviewDismissedEvent { createdAt previousReviewState }
    }
  }
`;

function splitRepo(repo: string): { owner: string; name: string } {
  const [owner, name] = repo.split("/");
  return { owner, name };
}

function mapTimeline(nodes: any[]): RawPrEvent[] {
  const out: RawPrEvent[] = [];
  for (const n of nodes ?? []) {
    switch (n?.__typename) {
      case "PullRequestCommit": {
        const c = n.commit;
        if (!c?.committedDate) break;
        const merge = (c.parents?.totalCount ?? 1) > 1 || MERGE_HEADLINE.test(c.messageHeadline ?? "");
        out.push({ kind: "commit", at: c.committedDate, merge });
        break;
      }
      case "HeadRefForcePushedEvent":
        out.push({ kind: "force_push", at: n.createdAt, actor: n.actor?.login ?? null });
        break;
      case "PullRequestReview":
        // Pending reviews have no submittedAt and aren't visible to anyone yet.
        if (n.submittedAt && n.author?.login) out.push({ kind: "review", at: n.submittedAt, actor: n.author.login, state: n.state });
        break;
      case "IssueComment":
        if (n.author?.login) out.push({ kind: "comment", at: n.createdAt, actor: n.author.login });
        break;
      case "ReadyForReviewEvent":
        out.push({ kind: "ready", at: n.createdAt });
        break;
      case "ReviewDismissedEvent":
        out.push({ kind: "dismissed", at: n.createdAt, previousState: n.previousReviewState ?? null });
        break;
    }
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

function mapPr(repo: string, n: any, bots: string[]): RawPr | null {
  const author = n?.author?.login;
  if (!n || !author || isBot(author, bots)) return null;
  return {
    repo,
    number: n.number,
    title: n.title,
    url: n.url,
    author,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    isDraft: !!n.isDraft,
    additions: n.additions ?? 0,
    deletions: n.deletions ?? 0,
    mergeable: n.mergeable ?? "UNKNOWN",
    reviewDecision: n.reviewDecision ?? null,
    maintainerCanModify: !!n.maintainerCanModify,
    ciState: ciOf(n),
    labels: (n.labels?.nodes ?? []).map((l: any) => ({ name: l.name, color: l.color })),
    requestedReviewers: (n.reviewRequests?.nodes ?? [])
      .map((r: any) => r.requestedReviewer?.login ?? (r.requestedReviewer?.slug ? `team/${r.requestedReviewer.slug}` : null))
      .filter(Boolean),
    latestReviews: (n.latestOpinionatedReviews?.nodes ?? [])
      .filter((r: any) => r.author?.login && r.submittedAt)
      .map((r: any) => ({ author: r.author.login, state: r.state, at: r.submittedAt })),
    timeline: mapTimeline(n.timelineItems?.nodes ?? []),
    conflictSince: null,
    conflictResolvedAt: null,
  };
}

const ciOf = (n: any): string | null => n?.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null;

// Open PRs. Incremental: the listing also reads each PR's updatedAt,
// mergeability and CI state (cheap), and full detail is fetched only for PRs
// that changed since the previous run. Mergeability and CI can change without
// touching updatedAt (the base branch moves, a check finishes), which is why
// they come from the listing for every PR. `prev` is null for a full fetch.
async function fetchOpen(gql: Gql, repo: string, bots: string[], prev: Map<number, RawPr> | null): Promise<{ prs: RawPr[]; fetched: number }> {
  const { owner, name } = splitRepo(repo);
  const listed = await listOpen(gql, owner, name, "pullRequests", `updatedAt mergeable ${CI_FIELD}`);
  const changed = listed.filter((n) => prev?.get(n.number)?.updatedAt !== n.updatedAt).map((n) => n.number as number);
  const nodes = await fetchByNumber(gql, owner, name, changed, "pullRequest", PR_FIELDS, "open", DETAIL_BATCH);
  const prs: RawPr[] = [];
  for (const l of listed) {
    const fresh = nodes.get(l.number);
    const pr = fresh ? mapPr(repo, fresh, bots) : prev?.get(l.number) ? { ...prev.get(l.number)! } : null;
    if (!pr) continue;
    pr.mergeable = l.mergeable ?? pr.mergeable;
    pr.ciState = ciOf(l);
    prs.push(pr);
  }

  // GitHub computes mergeability lazily: the first read after a push often
  // returns UNKNOWN and starts the computation. One delayed re-read settles most.
  const unknown = prs.filter((p) => p.mergeable === "UNKNOWN");
  if (unknown.length) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const res = await fetchByNumber(gql, owner, name, unknown.map((p) => p.number), "pullRequest", "mergeable", "mergeable", 50);
      for (const p of unknown) p.mergeable = res.get(p.number)?.mergeable ?? p.mergeable;
    } catch (e: any) {
      console.warn(`  ! ${repo}: mergeable re-read failed: ${e?.message}`);
    }
  }
  return { prs, fetched: changed.length };
}

const MERGED_FIELDS = `
  number title createdAt updatedAt mergedAt
  author { login }
  mergedBy { login }
  reviews(first: 10) { nodes { submittedAt author { login } } }
  comments(first: 10) { nodes { createdAt author { login } } }
`;

const toSec = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function mergedRow(n: any, bots: string[]): HistoryRow | null {
  const author = n?.author?.login;
  if (!n?.mergedAt || !author || isBot(author, bots)) return null;
  const a = author.toLowerCase();
  // First review or comment by someone other than the author or a bot.
  const first = [
    ...(n.reviews?.nodes ?? []).filter((r: any) => r.submittedAt).map((r: any) => ({ at: r.submittedAt, who: r.author?.login })),
    ...(n.comments?.nodes ?? []).map((c: any) => ({ at: c.createdAt, who: c.author?.login })),
  ]
    .filter((x: any) => x.who && x.who.toLowerCase() !== a && !isBot(x.who, bots))
    .map((x: any) => x.at as string)
    .sort()[0];
  return [n.number, n.title, author, toSec(n.createdAt), toSec(n.mergedAt), n.mergedBy?.login ?? null, first ? toSec(first) : null];
}

// Max pages of backfill per run (50 PRs each). A repo with more history than
// this finishes over several runs; the cursor is saved in history.json.
const BACKFILL_PAGES_PER_RUN = 120;

// Merged-PR history, in two walks that both upsert by PR number:
//  - recent: newest updates first, stopping at the previous sync (minus a
//    margin). Cheap — usually one page. Catches every new merge.
//  - backfill: oldest first, once, resumable. Fills in everything before the
//    first sync. A PR merged mid-backfill can land before the saved cursor,
//    but it was just updated, so the recent walk catches it.
async function updateHistory(
  gql: Gql,
  repo: string,
  prev: RepoHistory | undefined,
  bots: string[],
): Promise<RepoHistory> {
  const { owner, name } = splitRepo(repo);
  const startedAt = new Date().toISOString();
  const rows = new Map<number, HistoryRow>((prev?.rows ?? []).map((r) => [r[0], r]));
  const page = async (order: "UPDATED_AT DESC" | "CREATED_AT ASC", cursor: string | null, label: string) => {
    const [field, direction] = order.split(" ");
    const q = `query($owner: String!, $name: String!, $cursor: String) { ${RATE}
      repository(owner: $owner, name: $name) {
        pullRequests(states: MERGED, first: 50, after: $cursor, orderBy: {field: ${field}, direction: ${direction}}) {
          pageInfo { hasNextPage endCursor }
          nodes { ${MERGED_FIELDS} }
        }
      } }`;
    const res: any = await runQuery(gql, `${repo} ${label}`, q, { owner, name, cursor });
    const pr = res?.repository?.pullRequests;
    for (const n of pr?.nodes ?? []) {
      const row = mergedRow(n, bots);
      if (row) rows.set(row[0], row);
    }
    return { nodes: (pr?.nodes ?? []) as any[], next: pr?.pageInfo?.hasNextPage ? (pr.pageInfo.endCursor as string) : null };
  };

  // Recent walk. mergedAt <= updatedAt, so stopping on updatedAt can't skip a
  // recent merge. Six hours of overlap absorbs clock skew and late indexing.
  // On the first run the backfill covers everything, so one day is plenty.
  const since = new Date((prev?.syncedAt ? Date.parse(prev.syncedAt) : Date.now() - DAY_MS) - 6 * 3_600_000).toISOString();
  let cursor: string | null = null;
  let recentPages = 0;
  for (; recentPages < 200; recentPages++) {
    const { nodes, next } = await page("UPDATED_AT DESC", cursor, `merged recent p${recentPages}`);
    const oldest = nodes.at(-1)?.updatedAt;
    if (!next || (oldest && oldest < since)) break;
    cursor = next;
  }

  // Backfill, if not done yet.
  let backfillCursor = prev ? prev.backfillCursor : null;
  let backfilled = prev?.backfilled ?? false;
  let backfillPages = 0;
  if (!backfilled) {
    for (; backfillPages < BACKFILL_PAGES_PER_RUN; backfillPages++) {
      const { next } = await page("CREATED_AT ASC", backfillCursor, `merged backfill p${backfillPages}`);
      backfillCursor = next;
      if (!next) {
        backfilled = true;
        break;
      }
    }
  }

  console.log(
    `${repo}: merged history ${rows.size} PRs (${recentPages + 1} recent page(s)` +
      (backfillPages || !prev?.backfilled ? `, ${backfillPages + (backfilled && !prev?.backfilled ? 1 : 0)} backfill page(s)${backfilled ? ", complete" : ", continues next run"}` : "") +
      ")",
  );
  return {
    syncedAt: startedAt,
    backfillCursor: backfilled ? null : backfillCursor,
    backfilled,
    rows: Array.from(rows.values()).sort((a, b) => a[4] - b[4]),
  };
}

// Conflict start/resolve times aren't events on GitHub, so compare each PR's
// mergeability with what the previous run saw. A conflict's start is only
// known when a run saw the PR mergeable and the next saw it conflicting; one
// that predates the first run stays unknown rather than starting "now".
function applyState(prs: RawPr[], prev: SyncState): SyncState {
  const now = new Date().toISOString();
  const next: SyncState = { version: 2, prs: {} };
  for (const pr of prs) {
    const key = `${pr.repo}#${pr.number}`;
    const was = prev.prs[key];
    let entry: SyncState["prs"][string];
    if (pr.mergeable === "CONFLICTING") {
      entry = { m: "C", conflictSince: was?.m === "M" ? now : was?.conflictSince };
    } else if (pr.mergeable === "MERGEABLE") {
      entry = { m: "M", conflictResolvedAt: was?.m === "C" ? now : was?.conflictResolvedAt };
    } else {
      entry = { ...(was ?? {}) }; // UNKNOWN: no new information
    }
    pr.conflictSince = entry.conflictSince ?? null;
    pr.conflictResolvedAt = entry.conflictResolvedAt ?? null;
    next.prs[key] = JSON.parse(JSON.stringify(entry)); // drop undefined fields
  }
  return next;
}

export async function syncPulls(
  gql: Gql,
  config: DeskConfig,
  now: string,
  prev: { state: SyncState | null; history: HistoryFile | null; board: Snapshot | null },
): Promise<{ open: RawPr[]; state: SyncState; history: HistoryFile }> {
  const prevState: SyncState = prev.state?.version === 2 ? prev.state : { version: 2, prs: {} };
  const prevHistory = prev.history?.version === HISTORY_VERSION ? prev.history.repos : {};
  const history: HistoryFile = { version: HISTORY_VERSION, generatedAt: now, repos: {} };
  // Reuse the previous run's PRs unless it's time for a full fetch. The bot
  // list is applied when mapping, so a changed `bots` config also forces one.
  const full = !prev.board || prev.board.version !== SNAPSHOT_VERSION || !prevState.fullAt ||
    Date.parse(now) - Date.parse(prevState.fullAt) > FULL_EVERY_MS || prevState.bots !== config.bots.join(",");
  const reuse = full ? null : new Map(prev.board!.open.map((p) => [`${p.repo}#${p.number}`, p]));
  const open: RawPr[] = [];
  for (const repo of config.repos) {
    const mine = reuse ? new Map([...reuse.values()].filter((p) => p.repo === repo).map((p) => [p.number, p])) : null;
    const [o, h] = await Promise.all([fetchOpen(gql, repo, config.bots, mine), updateHistory(gql, repo, prevHistory[repo], config.bots)]);
    console.log(`${repo}: ${o.prs.length} open (${full ? "full fetch" : `${o.fetched} changed since the last run`})`);
    open.push(...o.prs);
    history.repos[repo] = h;
  }
  const state = applyState(open, prevState);
  state.fullAt = full ? now : prevState.fullAt;
  state.bots = config.bots.join(",");
  return { open, state, history };
}
