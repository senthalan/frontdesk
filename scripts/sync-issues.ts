// Issues for the Issues view, when the config has an `issues` block:
//   issue-board.json    open issues with their linked PRs and project items
//   issue-history.json  every closed issue, compact; extended each run
//
// Cost per repo: ~open/100 calls to list, ~open/25 for detail (~50 for 1,000
// open issues, 4 in flight), usually 1 for new closes, plus a one-time
// backfill of closed issues (closed/50 calls).

import { isBot } from "../src/lib/bots";
import type { PrDeskConfig, ProjectRefConfig } from "../src/lib/config";
import {
  ISSUE_BOARD_VERSION,
  ISSUE_HISTORY_VERSION,
  type IssueBoard,
  type IssueHistoryFile,
  type IssueHistoryRow,
  type ProjectInfo,
  type RawIssue,
  type RawProjectItem,
  type RepoIssueHistory,
} from "../src/lib/snapshot";
import { RATE, fetchByNumber, listOpenNumbers, runQuery, type Gql } from "./github";

const DETAIL_BATCH = 25;
const BACKFILL_PAGES_PER_RUN = 120;
const DAY_MS = 86_400_000;

type ProjectTarget = ProjectRefConfig & { role: ProjectInfo["role"]; owner: string };

function splitRepo(repo: string): { owner: string; name: string } {
  const [owner, name] = repo.split("/");
  return { owner, name };
}

function targets(config: PrDeskConfig): ProjectTarget[] {
  const issues = config.issues!;
  const defaultOwner = splitRepo(config.repos[0]).owner;
  const out: ProjectTarget[] = [];
  if (issues.roadmap) out.push({ ...issues.roadmap, role: "roadmap", owner: issues.roadmap.owner ?? defaultOwner });
  if (issues.triage) out.push({ ...issues.triage, role: "triage", owner: issues.triage.owner ?? defaultOwner });
  return out;
}

// Read each configured project once: its title and status options, and
// whether this token can read it at all. A private project is a config
// error, not something to quietly publish.
async function probeProjects(gql: Gql, list: ProjectTarget[]): Promise<ProjectInfo[]> {
  const out: ProjectInfo[] = [];
  for (const t of list) {
    const base = { role: t.role, owner: t.owner, number: t.project, title: null, url: null, statusOptions: [] as string[] };
    const q = `query($owner: String!, $number: Int!) { ${RATE}
      repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) {
        title url public
        fields(first: 50) { nodes { ... on ProjectV2SingleSelectField { name options { name } } } }
      } } } }`;
    let p: any;
    try {
      const res: any = await runQuery(gql, `project ${t.owner}#${t.project}`, q, { owner: t.owner, number: t.project });
      p = res?.repositoryOwner?.projectV2;
    } catch (e: any) {
      const msg = e?.errors?.[0]?.message ?? e?.message ?? String(e);
      console.warn(`  ! ${t.role} project ${t.owner}#${t.project}: ${msg}`);
      out.push({ ...base, ok: false, error: "This token can't read the project" });
      continue;
    }
    if (!p) {
      out.push({ ...base, ok: false, error: "Project not found, or this token can't read it" });
      continue;
    }
    if (!p.public) {
      throw new Error(
        `issues.${t.role}: project ${t.owner}#${t.project} is private. The page is public, so only public projects can be used.`,
      );
    }
    const status = (p.fields?.nodes ?? []).find((f: any) => f?.name === t.statusField);
    out.push({
      ...base,
      ok: true,
      title: p.title,
      url: p.url,
      statusOptions: (status?.options ?? []).map((o: any) => o.name),
    });
  }
  return out;
}

const ownerLogin = (p: any): string | null => p?.owner?.login ?? null;

// The privacy guard: projectItems lists every project the token can see,
// including private ones. Keep only configured, readable, public projects,
// and only the configured fields of those.
function keepItems(nodes: any[], readable: ProjectTarget[]): RawProjectItem[] {
  const out: RawProjectItem[] = [];
  for (const n of nodes ?? []) {
    const p = n?.project;
    if (!p?.public || !n.createdAt) continue;
    const t = readable.find(
      (r) => r.project === p.number && ownerLogin(p)?.toLowerCase() === r.owner.toLowerCase(),
    );
    if (!t) continue;
    const wanted = new Set([t.statusField, ...t.fields]);
    const fields: Record<string, string> = {};
    for (const v of n.fieldValues?.nodes ?? []) {
      const field = v?.field?.name;
      if (field && wanted.has(field) && typeof v.name === "string") fields[field] = v.name;
    }
    out.push({ project: p.number, addedAt: n.createdAt, fields });
  }
  return out;
}

const projectItemsQuery = (includeArchived: boolean, withFields: boolean) => `
  projectItems(first: 20, includeArchived: ${includeArchived}) { nodes {
    createdAt
    project { number public owner { ... on Organization { login } ... on User { login } } }
    ${withFields ? `fieldValues(first: 30) { nodes { ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2SingleSelectField { name } } } } }` : ""}
  } }`;

function openFields(withProjects: boolean) {
  return `
  number title url createdAt updatedAt
  author { login }
  issueType { name }
  milestone { title }
  labels(first: 20) { nodes { name color } }
  assignees(first: 10) { nodes { login } }
  comments { totalCount }
  reactions { totalCount }
  closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { number state url } }
  ${withProjects ? projectItemsQuery(false, true) : ""}
`;
}

function mapIssue(repo: string, n: any, bots: string[], readable: ProjectTarget[]): RawIssue | null {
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
    issueType: n.issueType?.name ?? null,
    labels: (n.labels?.nodes ?? []).map((l: any) => ({ name: l.name, color: l.color })),
    milestone: n.milestone?.title ?? null,
    assignees: (n.assignees?.nodes ?? []).map((a: any) => a?.login).filter(Boolean),
    comments: n.comments?.totalCount ?? 0,
    reactions: n.reactions?.totalCount ?? 0,
    linkedPrs: (n.closedByPullRequestsReferences?.nodes ?? [])
      .filter((p: any) => p?.number && p.url)
      .map((p: any) => ({ number: p.number, state: p.state, url: p.url })),
    projects: keepItems(n.projectItems?.nodes ?? [], readable),
  };
}

async function fetchOpenIssues(gql: Gql, repo: string, config: PrDeskConfig, readable: ProjectTarget[]): Promise<RawIssue[]> {
  const { owner, name } = splitRepo(repo);
  const numbers = await listOpenNumbers(gql, owner, name, "issues");
  const fields = openFields(readable.length > 0);
  const nodes = await fetchByNumber(gql, owner, name, numbers, "issue", fields, "open issues", DETAIL_BATCH);
  return numbers.map((n) => mapIssue(repo, nodes.get(n), config.bots, readable)).filter((i): i is RawIssue => !!i);
}

const toSec = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const REASON: Record<string, IssueHistoryRow[5]> = { COMPLETED: "C", NOT_PLANNED: "N", DUPLICATE: "D" };

function closedRow(n: any, bots: string[], roadmap: ProjectTarget | undefined): IssueHistoryRow | null {
  const author = n?.author?.login;
  if (!n?.closedAt || n.state !== "CLOSED" || !author || isBot(author, bots)) return null;
  const items = roadmap ? keepItems(n.projectItems?.nodes ?? [], [roadmap]) : [];
  const added = items.map((i) => i.addedAt).sort()[0];
  return [
    n.number,
    n.title,
    author,
    toSec(n.createdAt),
    toSec(n.closedAt),
    // Issues closed before GitHub recorded a reason count as completed.
    REASON[n.stateReason] ?? "C",
    n.issueType?.name ?? null,
    (n.labels?.nodes ?? []).map((l: any) => l.name),
    added ? toSec(added) : null,
  ];
}

// Closed-issue history, the same two walks as merged PRs (see sync.ts):
// recent updates until the previous sync, plus a one-time resumable backfill.
async function updateIssueHistory(
  gql: Gql,
  repo: string,
  prev: RepoIssueHistory | undefined,
  config: PrDeskConfig,
  roadmap: ProjectTarget | undefined,
  openNumbers: Set<number>,
): Promise<RepoIssueHistory> {
  const { owner, name } = splitRepo(repo);
  const startedAt = new Date().toISOString();
  const rows = new Map<number, IssueHistoryRow>((prev?.rows ?? []).map((r) => [r[0], r]));
  const fields = `
    number title state createdAt updatedAt closedAt stateReason
    author { login }
    issueType { name }
    labels(first: 20) { nodes { name } }
    ${roadmap ? projectItemsQuery(true, false) : ""}
  `;
  const page = async (order: "UPDATED_AT DESC" | "CREATED_AT ASC", cursor: string | null, label: string) => {
    const [field, direction] = order.split(" ");
    const q = `query($owner: String!, $name: String!, $cursor: String) { ${RATE}
      repository(owner: $owner, name: $name) {
        issues(states: CLOSED, first: 50, after: $cursor, orderBy: {field: ${field}, direction: ${direction}}) {
          pageInfo { hasNextPage endCursor }
          nodes { ${fields} }
        }
      } }`;
    const res: any = await runQuery(gql, `${repo} ${label}`, q, { owner, name, cursor });
    const conn = res?.repository?.issues;
    for (const n of conn?.nodes ?? []) {
      const row = closedRow(n, config.bots, roadmap);
      if (!row) continue;
      // Without access to the roadmap this run, keep what an earlier run saw.
      if (!roadmap) row[8] = rows.get(row[0])?.[8] ?? null;
      rows.set(row[0], row);
    }
    return { nodes: (conn?.nodes ?? []) as any[], next: conn?.pageInfo?.hasNextPage ? (conn.pageInfo.endCursor as string) : null };
  };

  // closedAt <= updatedAt, so stopping on updatedAt can't skip a close.
  const since = new Date((prev?.syncedAt ? Date.parse(prev.syncedAt) : Date.now() - DAY_MS) - 6 * 3_600_000).toISOString();
  let cursor: string | null = null;
  let recentPages = 0;
  for (; recentPages < 200; recentPages++) {
    const { nodes, next } = await page("UPDATED_AT DESC", cursor, `closed issues recent p${recentPages}`);
    const oldest = nodes.at(-1)?.updatedAt;
    if (!next || (oldest && oldest < since)) break;
    cursor = next;
  }

  let backfillCursor = prev ? prev.backfillCursor : null;
  let backfilled = prev?.backfilled ?? false;
  let backfillPages = 0;
  if (!backfilled) {
    for (; backfillPages < BACKFILL_PAGES_PER_RUN; backfillPages++) {
      const { next } = await page("CREATED_AT ASC", backfillCursor, `closed issues backfill p${backfillPages}`);
      backfillCursor = next;
      if (!next) {
        backfilled = true;
        break;
      }
    }
  }

  // A reopened issue is open again: drop its old closed row.
  for (const n of openNumbers) rows.delete(n);

  console.log(
    `${repo}: closed issues ${rows.size} (${recentPages + 1} recent page(s)` +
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

export async function syncIssues(
  gql: Gql,
  config: PrDeskConfig,
  now: string,
  prevHistory: IssueHistoryFile | null,
): Promise<{ board: IssueBoard; history: IssueHistoryFile }> {
  const list = targets(config);
  const projects = await probeProjects(gql, list);
  const readable = list.filter((t) => projects.find((p) => p.role === t.role)?.ok);
  const roadmap = readable.find((t) => t.role === "roadmap");
  const prev = prevHistory?.version === ISSUE_HISTORY_VERSION ? prevHistory.repos : {};

  const open: RawIssue[] = [];
  const history: IssueHistoryFile = { version: ISSUE_HISTORY_VERSION, generatedAt: now, repos: {} };
  for (const repo of config.repos) {
    const issues = await fetchOpenIssues(gql, repo, config, readable);
    const openNumbers = new Set(issues.map((i) => i.number));
    history.repos[repo] = await updateIssueHistory(gql, repo, prev[repo], config, roadmap, openNumbers);
    console.log(`${repo}: ${issues.length} open issues`);
    open.push(...issues);
  }
  return { board: { version: ISSUE_BOARD_VERSION, generatedAt: now, projects, open }, history };
}
