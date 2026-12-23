// What every view shares: the data, the group and repo filters (which carry
// across views), and the side panel. Views read it with useDesk() instead of
// threading props through App.

import { createContext, useContext } from "react";
import type { DeskConfig } from "../core/config";
import type { MergedPr } from "../subjects/pulls/insights";
import type { DeskData } from "./data";

export const ALL = "all";

// One side panel at a time; panels link to each other (PR → author → their PRs).
// A "pr" that isn't open any more resolves to its merged record (see Panels).
export type Panel =
  | { kind: "pr"; id: string }
  | { kind: "merged"; pr: MergedPr }
  | { kind: "person"; login: string }
  | { kind: "issue"; id: string }
  | { kind: "discussion"; id: string }
  | null;

export type View = "overview" | "queue" | "issues" | "discussions" | "insights" | "people" | "about";

export type Desk = DeskData & {
  config: DeskConfig;
  // "owner/name" of the repo hosting the desk, when known.
  host: string | null;
  // A group key, "community" or "all".
  group: string;
  setGroup: (g: string) => void;
  // "" = every repo.
  repo: string;
  setRepo: (r: string) => void;
  multiRepo: boolean;
  labelOf: (group: string) => string;
  // Open a side panel. `list` is the list it was opened from (ids, in the
  // order shown), which gives the panel its Previous and Next.
  open: (p: NonNullable<Panel>, list?: string[]) => void;
  // The link that opens a panel, for real <a href> rows.
  hrefFor: (p: NonNullable<Panel>) => string;
  // Switch view, with that view's own URL keys and optionally another group.
  go: (v: View, params?: Record<string, string>) => void;
  // Where in the header a view puts its group and repo filters.
  filterSlot: HTMLElement | null;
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
