// Everyone the desk knows about: authors of open and merged PRs, plus everyone
// listed in the config, with the group today's config puts them in. Pure, like
// derive.ts and trends.ts.

import { isBot } from "./bots";
import type { PrDeskConfig } from "./config";
import { classifyAuthor, type GroupSource } from "./derive";
import type { HistoryFile } from "./snapshot";

export type Person = {
  login: string;
  group: string;
  source: GroupSource;
  open: number;
  merged: number;
  lastActiveAt: number | null; // Unix seconds: latest merge or open-PR creation
};

export function listPeople(
  config: PrDeskConfig,
  history: HistoryFile | null,
  openPrs: { author: string; repo: string; createdAt: string }[],
  repo: string | null = null,
): Person[] {
  const by = new Map<string, Person>();
  const get = (login: string) => {
    const k = login.toLowerCase();
    let p = by.get(k);
    if (!p) {
      const { group, source } = classifyAuthor(login, config);
      by.set(k, (p = { login, group, source, open: 0, merged: 0, lastActiveAt: null }));
    }
    return p;
  };
  const seen = (p: Person, sec: number) => (p.lastActiveAt = Math.max(p.lastActiveAt ?? 0, sec));

  for (const login of [...config.groups.flatMap((g) => g.members), ...config.community.members]) get(login);
  for (const pr of openPrs) {
    if ((repo && pr.repo !== repo) || isBot(pr.author, config.bots)) continue;
    const p = get(pr.author);
    p.open++;
    seen(p, Date.parse(pr.createdAt) / 1000);
  }
  for (const [r, h] of Object.entries(history?.repos ?? {})) {
    if (repo && r !== repo) continue;
    for (const [, , author, , mergedAt] of h.rows) {
      if (isBot(author, config.bots)) continue;
      const p = get(author);
      p.merged++;
      seen(p, mergedAt);
    }
  }
  // Most involved first, then most recent.
  return [...by.values()].sort(
    (a, b) => b.open + b.merged - (a.open + a.merged) || (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) || a.login.localeCompare(b.login),
  );
}
