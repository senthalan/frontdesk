// Discussions for the Discussions view, when the config has a `discussions`
// block: discussion-board.json, every discussion (open and closed) in the
// configured categories. Listing costs ~n/100 calls; detail (~n/20 calls) is
// fetched only for discussions updated since the previous run, with a full
// refetch daily or when the categories or bots change (upvotes, for one,
// don't touch updatedAt).

import { isBot } from "../../core/bots";
import type { DeskConfig } from "../../core/config";
import { DISCUSSION_BOARD_VERSION, type DiscussionBoard, type RawDiscussion } from "./files";
import { RATE, fetchByNumber, runQuery, type Gql } from "../../../cli/github";

const DETAIL_BATCH = 20;

const FIELDS = `
  number title url createdAt updatedAt closed closedAt stateReason upvoteCount answerChosenAt
  author { login }
  category { name }
  answer { author { login } }
  comments(first: 50) { nodes {
    createdAt author { login } body
    replies(first: 30) { nodes { createdAt author { login } body } }
  } }
`;

const FULL_EVERY_MS = 24 * 3_600_000;

type Listed = { number: number; updatedAt: string; category: string | null };

async function listAll(gql: Gql, owner: string, name: string): Promise<Listed[]> {
  const q = `query($owner: String!, $name: String!, $cursor: String) { ${RATE}
    repository(owner: $owner, name: $name) {
      hasDiscussionsEnabled
      discussions(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { number updatedAt category { name } } }
    } }`;
  const out: Listed[] = [];
  let cursor: string | null = null;
  for (let p = 0; p < 100; p++) {
    const res: any = await runQuery(gql, `${owner}/${name} discussions p${p}`, q, { owner, name, cursor });
    const repo = res?.repository;
    if (!repo) throw new Error(`Repository ${owner}/${name} not found or not readable with this token`);
    if (!repo.hasDiscussionsEnabled) return [];
    for (const n of repo.discussions?.nodes ?? []) {
      if (n?.number) out.push({ number: n.number, updatedAt: n.updatedAt, category: n.category?.name ?? null });
    }
    if (!repo.discussions?.pageInfo?.hasNextPage) break;
    cursor = repo.discussions.pageInfo.endCursor;
  }
  return out;
}

// "#123" (not part of a word, an entity like &#39; or a URL path) or a full
// link to an issue in this repo. Only the numbers are kept, never the text.
function issueRefs(text: string, repo: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?<![\w&/])#(\d+)\b/g)) out.push(Number(m[1]));
  const link = new RegExp(`github\\.com/${repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/issues/(\\d+)`, "gi");
  for (const m of text.matchAll(link)) out.push(Number(m[1]));
  return out;
}

function mapDiscussion(repo: string, n: any, config: DeskConfig): RawDiscussion | null {
  const author = n?.author?.login;
  const category = n?.category?.name;
  const categories = config.discussions!.categories;
  if (!n || !author || isBot(author, config.bots) || !category || !(category in categories)) return null;
  const replies: RawDiscussion["replies"] = [];
  const refs = new Set<number>();
  for (const c of n.comments?.nodes ?? []) {
    for (const x of [c, ...(c?.replies?.nodes ?? [])]) {
      if (!x?.createdAt) continue;
      // A deleted account shows as no author; keep the reply, unattributed.
      replies.push({ at: x.createdAt, author: x.author?.login ?? "ghost" });
      for (const r of issueRefs(x.body ?? "", repo)) if (r !== n.number) refs.add(r);
    }
  }
  replies.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return {
    repo,
    number: n.number,
    title: n.title,
    url: n.url,
    author,
    category,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    closed: !!n.closed,
    closedAt: n.closedAt ?? null,
    stateReason: n.closed ? n.stateReason ?? null : null,
    upvotes: n.upvoteCount ?? 0,
    answeredAt: n.answerChosenAt ?? null,
    answeredBy: n.answer?.author?.login ?? null,
    replies,
    refs: [...refs].sort((a, b) => a - b),
  };
}

export async function syncDiscussions(gql: Gql, config: DeskConfig, now: string, prev: DiscussionBoard | null): Promise<DiscussionBoard> {
  const categories = config.discussions!.categories;
  const signature = JSON.stringify([Object.keys(categories), config.bots]);
  const full = !prev || prev.version !== DISCUSSION_BOARD_VERSION || !prev.fullAt || prev.signature !== signature ||
    Date.parse(now) - Date.parse(prev.fullAt) > FULL_EVERY_MS;
  const reuse = new Map(full ? [] : prev!.discussions.map((d) => [`${d.repo}#${d.number}`, d]));
  const discussions: RawDiscussion[] = [];
  for (const repo of config.repos) {
    const [owner, name] = repo.split("/");
    // Untracked categories are skipped before any detail is fetched.
    const listed = (await listAll(gql, owner, name)).filter((l) => l.category && l.category in categories);
    const changed = listed.filter((l) => reuse.get(`${repo}#${l.number}`)?.updatedAt !== l.updatedAt).map((l) => l.number);
    const nodes = await fetchByNumber(gql, owner, name, changed, "discussion", FIELDS, "discussions", DETAIL_BATCH);
    const mine = listed
      .map((l) => (nodes.has(l.number) ? mapDiscussion(repo, nodes.get(l.number), config) : reuse.get(`${repo}#${l.number}`) ?? null))
      .filter((d): d is RawDiscussion => !!d);
    console.log(`${repo}: ${mine.length} discussions in tracked categories (${full ? "full fetch" : `${changed.length} changed since the last run`})`);
    discussions.push(...mine);
  }
  return { version: DISCUSSION_BOARD_VERSION, generatedAt: now, fullAt: full ? now : prev!.fullAt, signature, discussions };
}
