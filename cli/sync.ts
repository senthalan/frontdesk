// Fetches everything the desk shows and writes it under public/data/:
//   config.json          the parsed config; the page reads it first
//   pr-board.json        open PRs           (unless `"pulls": false`)
//   history.json         every merged PR, compact (Insights, People)
//   state.json           conflict tracking carried to the next run
//   issue-board.json     open issues        (config `issues`)
//   issue-history.json   every closed issue (config `issues`)
//   discussion-board.json every discussion (config `discussions`)
// Each subject's fetching lives in src/subjects/<subject>/sync.ts; this file
// runs them side by side and writes the results.
//
//   GITHUB_TOKEN=$(gh auth token) npm run sync

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseConfig, type DeskConfig } from "../src/core/config";
import { CONFIG_FILE_VERSION, type PublishedConfig } from "../src/core/published";
import { SNAPSHOT_VERSION, type HistoryFile, type Snapshot, type SyncState } from "../src/subjects/pulls/files";
import type { IssueHistoryFile } from "../src/subjects/issues/files";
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

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(value), "utf8");
  await rename(tmp, file);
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
  const discussionsSync = config.discussions ? syncDiscussions(gql, config, now) : null;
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
  if (config.pulls !== false) {
    const pulls = await syncPulls(gql, config, now, {
      state: await readJson<SyncState>(out("state.json")),
      history: await readJson<HistoryFile>(out("history.json")),
    });
    const snapshot: Snapshot = { version: SNAPSHOT_VERSION, generatedAt: now, open: pulls.open };
    await writeJson(out("pr-board.json"), snapshot);
    await writeJson(out("state.json"), pulls.state);
    await writeJson(out("history.json"), pulls.history);
    const merged = Object.values(pulls.history.repos).reduce((n, h) => n + h.rows.length, 0);
    note = `${pulls.open.length} open PRs, ${merged} merged in history`;
  }

  if (issuesSync) {
    const { board, history } = await issuesSync;
    await writeJson(out("issue-board.json"), board);
    await writeJson(out("issue-history.json"), history);
    const closed = Object.values(history.repos).reduce((n, h) => n + h.rows.length, 0);
    note += `, ${board.open.length} open and ${closed} closed issues`;
  }
  if (discussionsSync) {
    const board = await discussionsSync;
    await writeJson(out("discussion-board.json"), board);
    note += `, ${board.discussions.length} discussions`;
  }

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
