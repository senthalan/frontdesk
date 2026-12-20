// Fixture loading for the tests. The fixtures are a trimmed real sync
// (cli/make-fixtures.ts); `now` is that sync's time so ages are stable.

import { readFileSync } from "node:fs";
import { parseConfig } from "../src/core/config";
import type { HistoryFile, Snapshot } from "../src/subjects/pulls/files";
import type { IssueBoard, IssueHistoryFile } from "../src/subjects/issues/files";
import type { DiscussionBoard } from "../src/subjects/discussions/files";

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), "utf8")) as T;

export const config = parseConfig(read("config.json"));
export const snap = read<Snapshot>("pr-board.json");
export const now = Date.parse(snap.generatedAt);
export const history = read<HistoryFile>("history.json");
export const issueBoard = read<IssueBoard>("issue-board.json");
export const issueHistory = read<IssueHistoryFile>("issue-history.json");
export const discussionBoard = read<DiscussionBoard>("discussion-board.json");

export const round = (n: number | null | undefined, d = 3) => (n == null ? n : Math.round(n * 10 ** d) / 10 ** d);
