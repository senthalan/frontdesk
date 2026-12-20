// Groups come only from the config lists. Anyone not listed is community.
// No GitHub profile data is ever used (see AGENTS.md, "Groups").

import type { DeskConfig } from "./config";
import { RESERVED_GROUP } from "./constants";

export const COMMUNITY = RESERVED_GROUP;

export type GroupSource = "member" | "default";

export function classifyAuthor(login: string, config: DeskConfig): { group: string; source: GroupSource } {
  const l = login.toLowerCase();
  const has = (list: string[]) => list.some((m) => m.toLowerCase() === l);
  if (has(config.community.members)) return { group: COMMUNITY, source: "member" };
  for (const g of config.groups) if (has(g.members)) return { group: g.key, source: "member" };
  return { group: COMMUNITY, source: "default" };
}

export function groupLabel(config: DeskConfig, key: string): string {
  if (key === COMMUNITY) return config.community.label;
  return config.groups.find((g) => g.key === key)?.label ?? key;
}

// Community first, then groups in config order (also the chart color order).
export function groupKeys(config: DeskConfig): string[] {
  return [COMMUNITY, ...config.groups.map((g) => g.key)];
}

