// Everyone the desk knows about: authors of open and merged PRs, of issues
// and of discussions (when tracked), plus everyone listed in the config, with
// the group today's config puts them in. Pure, like derive.ts and trends.ts.

import { isBot } from "../core/bots";
import type { PrDeskConfig } from "../core/config";
import { classifyAuthor, type GroupSource } from "../core/groups";
import type { HistoryFile } from "../subjects/pulls/files";
import type { IssueItem } from "../subjects/issues/derive";
import type { DiscussionItem } from "../subjects/discussions/derive";

export type Person = {
  login: string;
  group: string;
  source: GroupSource;
  open: number;
  merged: number;
  openIssues: number;
  issues: number; // opened, open or closed
  discussions: number; // posted
  // Unix seconds: latest PR opened or merged, issue opened or closed,
  // discussion posted.
  lastActiveAt: number | null;
};

export function listPeople(
  config: PrDeskConfig,
  history: HistoryFile | null,
  openPrs: { author: string; repo: string; createdAt: string }[],
  repo: string | null = null,
  // Already narrowed to the repo; null when not tracked or not loaded yet.
  issues: IssueItem[] | null = null,
  discussions: DiscussionItem[] | null = null,
): Person[] {
  const by = new Map<string, Person>();
  const get = (login: string) => {
    const k = login.toLowerCase();
    let p = by.get(k);
    if (!p) {
      const { group, source } = classifyAuthor(login, config);
      by.set(k, (p = { login, group, source, open: 0, merged: 0, openIssues: 0, issues: 0, discussions: 0, lastActiveAt: null }));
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
  // Issue and discussion authors are already bot-free (filtered at sync).
  const t = (iso: string) => Date.parse(iso) / 1000;
  for (const i of issues ?? []) {
    const p = get(i.author);
    p.issues++;
    if (i.open) p.openIssues++;
    seen(p, t(i.closedAt ?? i.createdAt));
  }
  for (const d of discussions ?? []) {
    const p = get(d.author);
    p.discussions++;
    seen(p, t(d.createdAt));
  }
  // Most involved first, then most recent.
  const involved = (p: Person) => p.open + p.merged + p.issues + p.discussions;
  return [...by.values()].sort(
    (a, b) => involved(b) - involved(a) || (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) || a.login.localeCompare(b.login),
  );
}
