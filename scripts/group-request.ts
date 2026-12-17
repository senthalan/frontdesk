// Turns a group-request issue into a change to pr-desk.config.json. Run by
// .github/workflows/pr-desk-group-request.yml.
//
// The page is static and holds no token, so it can't open a PR itself. The
// drawer and Trends open GitHub's new-issue form prefilled with one
// "- add `login` to **Label** [key]" line per person (see lib/constants.ts);
// the workflow runs this on the issue, then commits and opens the PR. Title
// and body are untrusted: they arrive through env vars, never interpolated into
// the workflow's shell, and only validated values leave here.
//
//   ISSUE_TITLE="pr-desk: add octocat to Core [core]" npx tsx scripts/group-request.ts
//
// Writes `status` (change | skip), `title` (for the PR) and `message` to
// $GITHUB_OUTPUT (or prints them when run locally).

import { appendFile, readFile, writeFile } from "node:fs/promises";
import { parseConfig } from "../src/lib/config";
import { GROUP_REQUEST_MAX, RESERVED_GROUP, parseGroupRequest } from "../src/lib/constants";

const file = process.env.PR_DESK_CONFIG ?? "pr-desk.config.json";

type Result = { status: "change" | "skip"; message: string; title?: string };

const list = (xs: string[]) => xs.map((x) => `\`${x}\``).join(", ");

async function run(): Promise<Result> {
  const requests = parseGroupRequest(process.env.ISSUE_TITLE ?? "", process.env.ISSUE_BODY ?? "");
  if (!requests.length) {
    return {
      status: "skip",
      message:
        "I couldn't find anyone to add. Each person needs a line like ``- add `octocat` to **Core** [core]``; " +
        "open the request again from the PR desk.",
    };
  }
  if (requests.length > GROUP_REQUEST_MAX) {
    return { status: "skip", message: `That's ${requests.length} people; send at most ${GROUP_REQUEST_MAX} per request.` };
  }

  const raw = JSON.parse(await readFile(file, "utf8"));
  const config = parseConfig(raw);
  const added = new Map<string, string[]>(); // target group label → logins
  const already: string[] = [];
  const unknown: string[] = [];
  let firstLogin = "";
  let firstLabel = "";

  for (const { login, key } of requests) {
    const same = (l: string) => l.toLowerCase() === login.toLowerCase();
    const inCommunityList = config.community.members.some(same);
    const current = inCommunityList ? undefined : config.groups.find((g) => g.members.some(same));
    // "community" means "in no group": take the login out of every group list.
    // Nothing is added to community.members; not being listed is enough.
    const toCommunity = key === RESERVED_GROUP;
    const group = toCommunity ? null : config.groups.find((g) => g.key === key);
    if (!toCommunity && !group) {
      unknown.push(`${login} [${key}]`);
      continue;
    }
    if (toCommunity ? !current : current?.key === key) {
      already.push(login);
      continue;
    }
    const label = group ? group.label : config.community.label;
    // Edit the raw JSON, not the parsed config, so defaults the team left out
    // aren't written into their file. A login lives in at most one list.
    for (const g of raw.groups ?? []) {
      if (Array.isArray(g.members)) g.members = g.members.filter((l: string) => !same(l));
    }
    if (Array.isArray(raw.community?.members)) raw.community.members = raw.community.members.filter((l: string) => !same(l));
    if (group) {
      const target = raw.groups.find((g: any) => g.key === key);
      target.members = [...(target.members ?? []), login];
    }
    added.set(label, [...(added.get(label) ?? []), login]);
    firstLogin ||= login;
    firstLabel ||= label;
  }

  const notes = [
    already.length ? `Already in their group: ${list(already)}.` : "",
    unknown.length ? `No such group: ${list(unknown)}.` : "",
  ].filter(Boolean);
  const count = [...added.values()].reduce((n, l) => n + l.length, 0);
  if (!count) return { status: "skip", message: ["Nothing to change.", ...notes].join(" ") };

  parseConfig(raw);
  await writeFile(file, JSON.stringify(raw, null, 2) + "\n");
  const adds = [...added].map(([label, logins]) => `${list(logins)} to ${label}`).join("; ");
  return {
    status: "change",
    title: count === 1 ? `Move ${firstLogin} to ${firstLabel}` : `Move ${count} people between groups`,
    message: [`Moves ${adds}.`, ...notes].join(" "),
  };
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
