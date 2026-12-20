// Builds the test fixtures from a local sync (public/data). Picks a few items
// of every stage and outcome so the golden tests cover the whole table while
// staying small. Re-running it changes the fixtures, so the golden snapshots
// in tests/__snapshots__ must be regenerated afterwards (npx vitest -u) —
// only do that on purpose.
//
//   GITHUB_TOKEN=$(gh auth token) npm run sync && npx tsx cli/make-fixtures.ts
//
// fixtures/config.json is kept by hand (it mirrors desk.config.json).

import { readFileSync, writeFileSync } from "node:fs";
import { derivePr } from "../src/subjects/pulls/derive";
import type { HistoryFile, Snapshot } from "../src/subjects/pulls/files";
import { deriveIssues } from "../src/subjects/issues/derive";
import type { IssueBoard, IssueHistoryFile } from "../src/subjects/issues/files";
import { deriveDiscussions } from "../src/subjects/discussions/derive";
import type { DiscussionBoard } from "../src/subjects/discussions/files";
import type { PublishedConfig } from "../src/core/published";

const read = <T>(f: string) => JSON.parse(readFileSync(`public/data/${f}`, "utf8")) as T;
const write = (f: string, v: unknown) => writeFileSync(`fixtures/${f}`, JSON.stringify(v, null, 1) + "\n");
const PER = 5;

function pick<T>(items: T[], key: (x: T) => string, per = PER): T[] {
  const seen = new Map<string, number>();
  return items.filter((x) => {
    const k = key(x);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n < per;
  });
}

const snap = read<Snapshot>("pr-board.json");
const now = Date.parse(snap.generatedAt);
const config = read<PublishedConfig>("config.json").config;
const prs = pick(snap.open, (p) => {
  const d = derivePr(p, { now, config });
  return `${d.stage}:${d.sla}`;
});
write("pr-board.json", { ...snap, open: prs });

const history = read<HistoryFile>("history.json");
for (const h of Object.values(history.repos)) h.rows = h.rows.slice(0, 60).concat(h.rows.slice(-240));
write("history.json", history);

const issueBoard = read<IssueBoard>("issue-board.json");
const issueHistory = read<IssueHistoryFile>("issue-history.json");
const issues = deriveIssues(issueBoard, issueHistory, config, now);
const keepOpen = new Set(pick(issues.filter((i) => i.open), (i) => `${i.tab}:${i.outcome.key}`).map((i) => i.id));
issueBoard.open = issueBoard.open.filter((i) => keepOpen.has(`${i.repo}#${i.number}`));
write("issue-board.json", issueBoard);
for (const h of Object.values(issueHistory.repos)) h.rows = h.rows.slice(0, 40).concat(h.rows.slice(-200));
write("issue-history.json", issueHistory);

const discussionBoard = read<DiscussionBoard>("discussion-board.json");
const allIssues = new Map(deriveIssues(read("issue-board.json"), read("issue-history.json"), config, now).map((i) => [i.id, i]));
const ds = deriveDiscussions(discussionBoard, config, allIssues, now);
const keepD = new Set(pick(ds, (d) => `${d.category}:${d.outcome.key}`, 6).map((d) => d.id));
discussionBoard.discussions = discussionBoard.discussions.filter((d) => keepD.has(`${d.repo}#${d.number}`));
write("discussion-board.json", discussionBoard);

console.log(`fixtures: ${prs.length} PRs, ${issueBoard.open.length} open issues, ${discussionBoard.discussions.length} discussions, now=${snap.generatedAt}`);
