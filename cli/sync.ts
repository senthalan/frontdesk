// Fetches everything the desk shows and writes it under public/data/:
//   config.json          the parsed config; the page reads it first
//   pr-board.json        open PRs           (unless `"pulls": false`)
//   history.json         every merged PR, compact (Insights, People)
//   state.json           conflict tracking carried to the next run
//   issue-board.json     open issues        (config `issues`)
//   issue-history.json   every closed issue (config `issues`)
//   discussion-board.json every discussion (config `discussions`)
//   overview.json        the Overview's counts, precomputed (subjects/overview.ts)
//   manifest.json        a content hash per file; the page fetches file?v=<hash>
// Each subject's fetching lives in src/subjects/<subject>/sync.ts; this file
// runs them side by side and writes the results. The previous run's files
// (restored from the live site in CI) let PRs and discussions be fetched
// incrementally and the histories be extended rather than rebuilt.
//
//   GITHUB_TOKEN=$(gh auth token) npm run sync

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseConfig, type DeskConfig } from "../src/core/config";
import { CONFIG_FILE_VERSION, type PublishedConfig } from "../src/core/published";
import { SNAPSHOT_VERSION, type HistoryFile, type Snapshot, type SyncState } from "../src/subjects/pulls/files";
import type { IssueHistoryFile } from "../src/subjects/issues/files";
import type { DiscussionBoard } from "../src/subjects/discussions/files";
import { buildOverview } from "../src/subjects/overview";
import { syncPulls } from "../src/subjects/pulls/sync";
import { syncIssues } from "../src/subjects/issues/sync";
import { syncDiscussions } from "../src/subjects/discussions/sync";
import { client, usage } from "./github";

const CONFIG_FILE = process.env.DESK_CONFIG ?? "desk.config.json";
const OUT_DIR = path.join("public", "data");
const out = (f: string) => path.join(OUT_DIR, f);

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

// Hash of every file the page reads, for manifest.json.
const hashes: Record<string, string> = {};

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const text = JSON.stringify(value);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, file);
  hashes[path.basename(file)] = createHash("sha256").update(text).digest("hex").slice(0, 12);
}

async function main() {
  const t0 = Date.now();
  const config: DeskConfig = parseConfig(JSON.parse(await readFile(CONFIG_FILE, "utf8")));
  const gql = client();
  const now = new Date().toISOString();

  // Subjects are independent: run them side by side (each keeps its own pool
  // of requests in flight) rather than one after another.
  const issuesSync = config.issues
    ? readJson<IssueHistoryFile>(out("issue-history.json")).then((prev) => syncIssues(gql, config, now, prev))
    : null;
  const discussionsSync = config.discussions
    ? readJson<DiscussionBoard>(out("discussion-board.json")).then((prev) => syncDiscussions(gql, config, now, prev))
    : null;
  // Don't leave a rejection unhandled while the PR sync is still running.
  issuesSync?.catch(() => {});
  discussionsSync?.catch(() => {});

  const site: PublishedConfig = {
    version: CONFIG_FILE_VERSION,
    generatedAt: now,
    host: process.env.GITHUB_REPOSITORY ?? null,
    config,
  };
  await writeJson(out("config.json"), site);

  let note = "";
  let pullHistory: HistoryFile | null = null;
  let issueData: Awaited<NonNullable<typeof issuesSync>> | null = null;
  let discussionBoard: DiscussionBoard | null = null;
  if (config.pulls !== false) {
    const pulls = await syncPulls(gql, config, now, {
      state: await readJson<SyncState>(out("state.json")),
      history: await readJson<HistoryFile>(out("history.json")),
      board: await readJson<Snapshot>(out("pr-board.json")),
    });
    pullHistory = pulls.history;
    const snapshot: Snapshot = { version: SNAPSHOT_VERSION, generatedAt: now, open: pulls.open };
    await writeJson(out("pr-board.json"), snapshot);
    await writeJson(out("state.json"), pulls.state);
    await writeJson(out("history.json"), pulls.history);
    const merged = Object.values(pulls.history.repos).reduce((n, h) => n + h.rows.length, 0);
    note = `${pulls.open.length} open PRs, ${merged} merged in history`;
  }

  if (issuesSync) {
    issueData = await issuesSync;
    const { board, history } = issueData;
    await writeJson(out("issue-board.json"), board);
    await writeJson(out("issue-history.json"), history);
    const closed = Object.values(history.repos).reduce((n, h) => n + h.rows.length, 0);
    note += `, ${board.open.length} open and ${closed} closed issues`;
  }
  if (discussionsSync) {
    const board = (discussionBoard = await discussionsSync);
    await writeJson(out("discussion-board.json"), board);
    note += `, ${board.discussions.length} discussions`;
  }

  await writeJson(
    out("overview.json"),
    buildOverview(config, Date.parse(now), {
      history: pullHistory,
      issueBoard: issueData?.board ?? null,
      issueHistory: issueData?.history ?? null,
      discussionBoard,
    }),
  );
  // Last, so it only ever names files that are already written. state.json
  // is for the next sync, not the page.
  const { ["state.json"]: _state, ...files } = hashes;
  await writeJson(out("manifest.json"), { version: 1, generatedAt: now, files });

  const { calls, lastRemaining } = usage();
  console.log(
    `Wrote ${OUT_DIR}: ${note.replace(/^, /, "")} ` +
      `— ${calls} API calls in ${((Date.now() - t0) / 1000).toFixed(1)}s` +
      (lastRemaining != null ? `, ${lastRemaining} left this hour` : ""),
  );
}

main().catch((e) => {
  console.error(e?.errors ? JSON.stringify(e.errors, null, 2) : e);
  process.exit(1);
});
