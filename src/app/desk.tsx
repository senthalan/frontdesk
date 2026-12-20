// What every view shares: the data, the group and repo filters (which carry
// across views), and the side panel. Views read it with useDesk() instead of
// threading props through App.

import { createContext, useContext } from "react";
import type { DeskConfig } from "../core/config";
import type { MonthPr } from "../subjects/pulls/insights";
import type { DeskData } from "./data";

export const ALL = "all";

// One side panel at a time; panels link to each other (PR → author → their PRs).
export type Panel =
  | { kind: "pr"; id: string }
  | { kind: "merged"; pr: MonthPr }
  | { kind: "person"; login: string }
  | { kind: "issue"; id: string }
  | { kind: "discussion"; id: string }
  | null;

export type View = "overview" | "queue" | "issues" | "discussions" | "insights" | "people" | "about";

export type Desk = DeskData & {
  config: DeskConfig;
  host: string | null;
  // "owner/name" of the repo hosting the desk, when known.
  // A group key, "community" or "all".
  group: string;
  setGroup: (g: string) => void;
  // "" = every repo.
  repo: string;
  setRepo: (r: string) => void;
  multiRepo: boolean;
  labelOf: (group: string) => string;
  open: (p: Panel) => void;
  switchView: (v: View) => void;
};

export const DeskContext = createContext<Desk | null>(null);

export function useDesk(): Desk {
  const d = useContext(DeskContext);
  if (!d) throw new Error("useDesk outside DeskContext");
  return d;
}

export const inRepo = <T extends { repo: string }>(items: T[], repo: string) => (repo ? items.filter((x) => x.repo === repo) : items);
export const inGroup = <T extends { group: string }>(items: T[], group: string) =>
  group === ALL ? items : items.filter((x) => x.group === group);

// Counts per group tab (plus "all") of the items that pass `keep`.
export function countByGroup<T extends { group: string }>(items: T[], keep: (x: T) => boolean = () => true) {
  const c: Record<string, number> = { [ALL]: 0 };
  for (const x of items) {
    if (!keep(x)) continue;
    c[ALL]++;
    c[x.group] = (c[x.group] ?? 0) + 1;
  }
  return c;
}
