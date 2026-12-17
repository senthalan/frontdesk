// Group key for everyone not in a configured group. Kept separate from
// config.ts so the browser bundle never pulls in zod.
export const RESERVED_GROUP = "community";

// Title of the issue the drawer opens to put an author in a group; the
// group-request workflow parses it back. The login has no "@" so GitHub
// doesn't notify the contributor about our bookkeeping.
const GROUP_REQUEST_PREFIX = "pr-desk: add ";

export function groupRequestTitle(login: string, label: string, key: string): string {
  return `${GROUP_REQUEST_PREFIX}${login} to ${label} [${key}]`;
}

export function parseGroupRequestTitle(title: string): { login: string; key: string } | null {
  const t = title.trim();
  if (!t.startsWith(GROUP_REQUEST_PREFIX)) return null;
  const m = /^([A-Za-z0-9][A-Za-z0-9-]{0,38}) to .+ \[([a-z0-9-]+)\]$/.exec(t.slice(GROUP_REQUEST_PREFIX.length));
  return m ? { login: m[1], key: m[2] } : null;
}
