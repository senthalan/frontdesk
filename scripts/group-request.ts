// Turns a "put this author in a group" issue into a change to
// pr-desk.config.json. Run by .github/workflows/pr-desk-group-request.yml.
//
// The page is static and holds no token, so it can't open a PR itself. It
// opens GitHub's new-issue form prefilled with a title in GROUP_REQUEST_TITLE
// form; the workflow runs this script on that issue, then commits and opens the
// PR. The title is untrusted input: it arrives through an env var, never
// interpolated into the workflow's shell, and only validated values leave here.
//
//   ISSUE_TITLE="pr-desk: add octocat to Core [core]" npx tsx scripts/group-request.ts
//
// Writes `status` (change | skip), `login`, `key`, `label` and `message` to
// $GITHUB_OUTPUT (or prints them when run locally).

import { appendFile, readFile, writeFile } from "node:fs/promises";
import { parseConfig } from "../src/lib/config";
import { parseGroupRequestTitle } from "../src/lib/constants";

const file = process.env.PR_DESK_CONFIG ?? "pr-desk.config.json";

type Result = { status: "change" | "skip"; message: string; login?: string; key?: string; label?: string };

async function run(): Promise<Result> {
  const req = parseGroupRequestTitle(process.env.ISSUE_TITLE ?? "");
  if (!req) {
    return {
      status: "skip",
      message:
        "I couldn't read this request. The title must look like `pr-desk: add <login> to <Group> [<key>]`; " +
        "open the request again from the drawer on the PR desk.",
    };
  }
  const { login, key } = req;
  const text = await readFile(file, "utf8");
  const raw = JSON.parse(text);
  const config = parseConfig(raw);
  const group = config.groups.find((g) => g.key === key);
  if (!group) {
    const keys = config.groups.map((g) => `\`${g.key}\``).join(", ") || "none";
    return { status: "skip", message: `There's no group \`${key}\` in the config (groups: ${keys}).` };
  }
  const same = (l: string) => l.toLowerCase() === login.toLowerCase();
  if (group.members.some(same) && !config.community.members.some(same)) {
    return { status: "skip", message: `\`${login}\` is already in ${group.label}; nothing to change.`, login, key, label: group.label };
  }

  // Edit the raw JSON, not the parsed config, so defaults the team left out
  // aren't written into their file. A login lives in exactly one list.
  const moved: string[] = [];
  for (const g of raw.groups ?? []) {
    if (Array.isArray(g.members) && g.members.some(same)) {
      g.members = g.members.filter((l: string) => !same(l));
      if (g.key !== key) moved.push(g.label ?? g.key);
    }
  }
  if (Array.isArray(raw.community?.members) && raw.community.members.some(same)) {
    raw.community.members = raw.community.members.filter((l: string) => !same(l));
    moved.push(config.community.label);
  }
  const target = raw.groups.find((g: any) => g.key === key);
  target.members = [...(target.members ?? []), login];

  parseConfig(raw);
  await writeFile(file, JSON.stringify(raw, null, 2) + "\n");
  const from = moved.length ? ` (moved from ${moved.join(", ")})` : "";
  return { status: "change", message: `Adds \`${login}\` to ${group.label}${from}.`, login, key, label: group.label };
}

async function main() {
  let result: Result;
  try {
    result = await run();
  } catch (e: any) {
    result = { status: "skip", message: `The config couldn't be updated: ${e?.message ?? e}` };
  }
  const lines = Object.entries(result).map(([k, v]) => `${k}=${String(v).replace(/\n/g, " ")}`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  else console.log(lines.join("\n"));
}

main();
