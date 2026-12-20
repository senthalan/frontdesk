// Group key for everyone not in a configured group. Kept separate from
// config.ts so the browser bundle never pulls in zod.
export const RESERVED_GROUP = "community";

// Calendar day names, Monday first (config `calendar.weekend`).
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

// Group requests: every drawer's group picker queues changes, and the changes
// bar opens one prefilled GitHub issue for them (the page has no token, so it
// can't open a PR); the group-request workflow reads it back and opens the
// config PR. Each person is one body line "- add `login` to **Label** [key]";
// key "community" means "in no group". A single-person title carries the same
// thing, in case the body was cleared. Logins have no "@" so GitHub doesn't
// ping contributors about our bookkeeping.
export const GROUP_REQUEST_PREFIX = "frontdesk: add ";
// Requests opened from a page built before the rename.
const OLD_PREFIX = "pr-desk: add ";
// Keeps the prefilled issue URL well under GitHub's length limit.
export const GROUP_REQUEST_MAX = 50;

export type GroupAssignment = { login: string; key: string };
type Labeled = GroupAssignment & { label: string };

const LOGIN = "[A-Za-z0-9][A-Za-z0-9-]{0,38}";
const LINE = new RegExp(`^- add \`(${LOGIN})\` to .+ \\[([a-z0-9-]+)\\]\\s*$`, "gm");
const TITLE = new RegExp(`^(${LOGIN}) to .+ \\[([a-z0-9-]+)\\]$`);

export function groupRequestTitle(people: Labeled[]): string {
  if (people.length === 1) {
    const [p] = people;
    return `${GROUP_REQUEST_PREFIX}${p.login} to ${p.label} [${p.key}]`;
  }
  return `${GROUP_REQUEST_PREFIX}${people.length} people to groups`;
}

export function groupRequestBody(people: Labeled[]): string {
  return (
    `Change the front desk group for ${people.length === 1 ? "this person" : "these people"}:\n\n` +
    people.map((p) => `- add \`${p.login}\` to **${p.label}** [${p.key}]`).join("\n") +
    "\n\nSubmitting this issue runs a workflow that opens a pull request editing `desk.config.json`; " +
    "a maintainer reviews and merges it. Keep the `- add` lines as they are: the workflow reads them."
  );
}

export function groupRequestUrl(host: string, people: Labeled[]): string {
  const q = new URLSearchParams({ title: groupRequestTitle(people), body: groupRequestBody(people) });
  return `https://github.com/${host}/issues/new?${q}`;
}

// Body lines win; the title is the fallback. One entry per login (the last).
export function parseGroupRequest(title: string, body: string): GroupAssignment[] {
  const found: GroupAssignment[] = [...body.matchAll(LINE)].map((m) => ({ login: m[1], key: m[2] }));
  const t = title.trim();
  const prefix = [GROUP_REQUEST_PREFIX, OLD_PREFIX].find((p) => t.startsWith(p));
  if (!found.length && prefix) {
    const m = TITLE.exec(t.slice(prefix.length));
    if (m) found.push({ login: m[1], key: m[2] });
  }
  const byLogin = new Map(found.map((a) => [a.login.toLowerCase(), a]));
  return [...byLogin.values()];
}
