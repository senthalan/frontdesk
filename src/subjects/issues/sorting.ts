// Which issues still need sorting, and what a row says about each. Pure; the
// sync counts with the same rules for the Overview.
//
// "Needs sorting" groups the outcomes that wait for someone to make a call: no
// type, a bug nobody triaged, a request that's neither on the roadmap nor
// rejected-and-closed. It isn't a turn or a target (issues have neither).

import type { DeskConfig } from "../../core/config";
import { projectInfo, type IssueItem } from "./derive";
import type { IssueBoard } from "./files";

// Why an open issue needs sorting.
export type SortReason = "type" | "triage" | "roadmap" | "rejected";

export function sortReason(i: IssueItem, board: IssueBoard | null, config: DeskConfig): SortReason | null {
  if (!i.open) return null;
  const key = i.outcome.key;
  if (key === "needs_type") return "type";
  if (key === "untriaged") return "triage";
  if (key === "not_on_roadmap") return "roadmap";
  if (key === "rejected") return "rejected";
  // On the triage board but still in its first column, or in none.
  const kind = config.issues?.kinds.find((k) => k.key === i.kind);
  if (kind?.untriaged && kind.project) {
    const first = projectInfo(board, kind.project)?.statusOptions[0];
    if (key === `${kind.project}:` || (first && key === `${kind.project}:${first}`)) return "triage";
  }
  return null;
}

const openPrs = (i: IssueItem) => i.linkedPrs.filter((p) => p.state === "OPEN");

export type IssueBucket = "sort" | "plan" | "none" | "closed";

export function issueBucket(i: IssueItem, board: IssueBoard | null, config: DeskConfig): IssueBucket {
  if (!i.open) return "closed";
  if (sortReason(i, board, config)) return "sort";
  // On a project with a status, or someone has a PR open for it.
  if (openPrs(i).length || (i.project && i.outcome.key.startsWith(`${i.project}:`))) return "plan";
  return "none";
}

// Where it stands, in a few words; the detail beside it; and what happens next.
export function issueNeed(i: IssueItem, board: IssueBoard | null, config: DeskConfig): { need: string; detail: string; next: string } {
  const prs = openPrs(i).map((p) => `#${p.number}`).join(", ");
  const prOpen = prs ? `PR ${prs} is open` : "";
  if (!i.open)
    return { need: i.outcome.label.replace("Closed · ", "Closed, "), detail: i.reason ?? "", next: "Nothing more to do here." };
  const status = i.project && i.outcome.key.startsWith(`${i.project}:`) ? i.outcome.key.slice(i.project.length + 1) : null;
  switch (sortReason(i, board, config)) {
    case "type":
      return { need: "Needs a type", detail: prOpen, next: "Set the issue type on GitHub, or add a label for its kind. It then moves to the right list." };
    case "triage":
      return status == null
        ? { need: "Needs triage", detail: `Not on the ${i.project} board`, next: `Add it to the ${i.project} board on GitHub and set its status.` }
        : { need: "Needs triage", detail: "On the board, not reviewed", next: status ? `Confirm the bug, then move it out of “${status}” on the ${i.project} board.` : `Set its status on the ${i.project} board.` };
    case "roadmap":
      return { need: "Needs a roadmap decision", detail: prOpen || "Not on the roadmap", next: "Add it to the roadmap, or close it as not planned." };
    case "rejected":
      return { need: "Rejected, still open", detail: prOpen, next: "Close it as not planned, with a short note on why." };
  }
  if (i.outcome.key === "fix_in_review") return { need: "Fix in review", detail: `PR ${prs}`, next: `Merging PR ${prs} closes this issue.` };
  if (i.outcome.key === "roadmap_unknown") return { need: "Roadmap unknown", detail: prOpen, next: "The sync couldn’t read the roadmap project." };
  if (status != null) {
    const place = i.mode === "roadmap" ? "On the roadmap" : `On the ${i.project} board`;
    return { need: place, detail: status || "No status yet", next: status ? `Its status there is “${status}”.` : "It’s there, but has no status yet." };
  }
  if (prs) return { need: "In review", detail: prOpen, next: `See PR ${prs}.` };
  return { need: "Open", detail: "No status yet", next: "It has a type, but isn’t planned yet." };
}

export type IssueFilter = "open" | "sort" | "type" | "triage" | "plan" | "none" | "closed";

export const ISSUE_FILTERS: { key: IssueFilter; label: string }[] = [
  { key: "open", label: "All open" },
  { key: "sort", label: "Needs sorting" },
  { key: "type", label: "Needs a type" },
  { key: "triage", label: "Needs triage" },
  { key: "plan", label: "Planned or in review" },
  { key: "none", label: "No plan yet" },
  { key: "closed", label: "Recently closed" },
];

// Links from before the filters were grouped (?outcome=…).
export function outcomeFilter(outcome: string | null): IssueFilter {
  if (!outcome) return "open";
  if (outcome === "needs_type") return "type";
  if (outcome === "untriaged") return "triage";
  if (outcome === "not_on_roadmap" || outcome === "rejected") return "sort";
  if (outcome === "fix_in_review") return "plan";
  return outcome.startsWith("closed") ? "closed" : "open";
}

export const RECENT_DAYS = 90;

export function filterIssues(items: IssueItem[], f: IssueFilter, board: IssueBoard | null, config: DeskConfig, now: number): IssueItem[] {
  switch (f) {
    case "open":
      return items.filter((i) => i.open);
    case "type":
    case "triage":
      return items.filter((i) => sortReason(i, board, config) === f);
    case "closed":
      return items.filter((i) => !i.open && Date.parse(i.closedAt!) >= now - RECENT_DAYS * 86_400_000);
    default:
      return items.filter((i) => issueBucket(i, board, config) === f);
  }
}
