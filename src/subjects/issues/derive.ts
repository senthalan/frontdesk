// Issue kind and outcome. Pure: the page classifies issues from today's
// config, so changing a kind rule or a project takes effect on the next
// deploy without re-syncing.
//
// There's deliberately no "whose turn" here: an issue is judged by where it
// ended up. Each configured kind has a mode (config `issues.kinds`):
//   fix      closed, or a fix in review, or its status on the kind's project
//   roadmap  on the kind's project (the roadmap), rejected, or not on it
//   plain    open or closed
// Issues no kind matches go to the last tab as "Needs a type".

import { businessDaysBetween } from "../../core/calendar";
import type { DeskConfig, IssueKindConfig, IssuesConfig } from "../../core/config";
import { classifyAuthor, type GroupSource } from "../../core/groups";
import type { Outcome } from "../../core/outcome";
import type { IssueHistoryFile, IssueBoard, ProjectInfo, RawIssue, RawProjectItem } from "./files";

export type IssueMode = IssueKindConfig["mode"];

// A kind's key, or "unclassified".
export type IssueKind = string;

export type IssueTab = { key: string; label: string; mode: IssueMode; kinds: IssueKindConfig[] };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Tabs in config order; a tab holds every kind that names it.
export function issueTabs(cfg: IssuesConfig): IssueTab[] {
  const tabs: IssueTab[] = [];
  for (const k of cfg.kinds) {
    const key = slug(k.tab);
    const t = tabs.find((x) => x.key === key);
    if (t) t.kinds.push(k);
    else tabs.push({ key, label: k.tab, mode: k.mode, kinds: [k] });
  }
  return tabs;
}

// The project that "time to roadmap" is measured on: the first roadmap
// kind's project.
export function roadmapProject(cfg: IssuesConfig): string | null {
  return cfg.kinds.find((k) => k.mode === "roadmap" && k.project)?.project ?? null;
}

// GitHub issue type first; labels only when the type doesn't match a kind.
export function issueKind(issueType: string | null, labels: string[], cfg: IssuesConfig): IssueKind {
  const t = issueType?.toLowerCase();
  if (t) for (const k of cfg.kinds) if (k.types.some((x) => x.toLowerCase() === t)) return k.key;
  const have = new Set(labels.map((l) => l.toLowerCase()));
  for (const k of cfg.kinds) if (k.labels.some((x) => have.has(x.toLowerCase()))) return k.key;
  return "unclassified";
}

export type IssueItem = {
  id: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  group: string;
  groupSource: GroupSource;
  kind: IssueKind;
  // Display name of the kind ("Bug", "Task", …).
  kindLabel: string;
  tab: string;
  mode: IssueMode;
  outcome: Outcome;
  open: boolean;
  createdAt: string;
  updatedAt: string | null;
  closedAt: string | null;
  // Business days: open → now, closed → when it closed.
  ageDays: number;
  // Business days since the last update (open issues only).
  idleDays: number | null;
  issueType: string | null;
  labels: { name: string; color: string }[];
  highlights: string[];
  reason: string | null;
  milestone: string | null;
  assignees: string[];
  comments: number | null;
  reactions: number | null;
  linkedPrs: RawIssue["linkedPrs"];
  // The kind's project (name from config) and the issue's item on it.
  project: string | null;
  projectItem: RawProjectItem | null;
  roadmapAddedAt: string | null;
};

const CLOSED_DONE: Record<IssueMode, string> = { fix: "Closed · fixed", roadmap: "Closed · delivered", plain: "Closed · done" };

function matchesPrefix(name: string, list: string[]): boolean {
  const n = name.toLowerCase();
  return list.some((p) => (p.endsWith("/") ? n.startsWith(p.toLowerCase()) : n === p.toLowerCase()));
}

export function projectInfo(board: IssueBoard | null, name: string | null | undefined): ProjectInfo | null {
  return (name && board?.projects.find((p) => p.name === name)) || null;
}

function itemOn(issue: RawIssue, cfg: IssuesConfig, name: string | null | undefined): RawProjectItem | null {
  const p = name ? cfg.projects[name] : null;
  return p ? issue.projects.find((x) => x.project === p.number) ?? null : null;
}

const kindLabel = (k: IssueKindConfig | undefined) => (k ? k.label ?? k.key.charAt(0).toUpperCase() + k.key.slice(1) : "Unclassified");

function openOutcome(kind: IssueKindConfig | undefined, issue: RawIssue, item: RawProjectItem | null, board: IssueBoard | null, cfg: IssuesConfig): Outcome {
  if (!kind) return { key: "needs_type", label: "Needs a type", tone: "warn", open: true };
  const name = kind.project ?? null;
  const info = projectInfo(board, name);
  const statusField = name ? cfg.projects[name].statusField : "Status";
  if (kind.mode === "fix") {
    if (issue.linkedPrs.some((p) => p.state === "OPEN")) return { key: "fix_in_review", label: "Fix in review", tone: "info", open: true };
    const status = item?.fields[statusField];
    if (item) return { key: `${name}:${status ?? ""}`, label: status ?? `On ${name} board`, tone: "neutral", open: true };
    if (kind.untriaged && info?.ok) return { key: "untriaged", label: `Not on ${name} board`, tone: "warn", open: true };
    return { key: "open", label: "Open", tone: "neutral", open: true };
  }
  if (kind.mode === "roadmap") {
    if (info && !info.ok) return { key: "roadmap_unknown", label: "Roadmap unknown", tone: "neutral", open: true };
    if (!name || !info) return { key: "open", label: "Open", tone: "neutral", open: true };
    if (item) {
      const rejected = cfg.projects[name].rejectedValues;
      if (Object.values(item.fields).some((v) => rejected.includes(v))) {
        return { key: "rejected", label: "Rejected", tone: "danger", open: true };
      }
      const status = item.fields[statusField];
      return { key: `${name}:${status ?? ""}`, label: status ? `Roadmap · ${status}` : "On roadmap", tone: "ok", open: true };
    }
    return { key: "not_on_roadmap", label: "Not on roadmap", tone: "warn", open: true };
  }
  return { key: kind.key, label: kindLabel(kind), tone: "neutral", open: true };
}

// Chip order for a tab: open outcomes first (project statuses in board
// order), then closed. Chips with no issues are left out by the view.
export function outcomeOrder(tab: IssueTab, board: IssueBoard | null): string[] {
  const closed = ["closed_done", "closed_not_planned"];
  const name = tab.kinds.find((k) => k.project)?.project ?? null;
  const statuses = (projectInfo(board, name)?.statusOptions ?? []).map((s) => `${name}:${s}`);
  if (tab.mode === "fix") return ["untriaged", "open", ...statuses, `${name}:`, "fix_in_review", ...closed];
  if (tab.mode === "roadmap") return ["not_on_roadmap", "roadmap_unknown", "open", ...statuses, `${name}:`, "rejected", ...closed];
  return ["needs_type", ...tab.kinds.map((k) => k.key), ...closed];
}

export function deriveIssues(
  board: IssueBoard | null,
  history: IssueHistoryFile | null,
  config: DeskConfig,
  now: number,
): IssueItem[] {
  const cfg = config.issues;
  if (!cfg) return [];
  const tabs = issueTabs(cfg);
  const kindOf = new Map(cfg.kinds.map((k) => [k.key, k]));
  const tabOf = new Map(tabs.flatMap((t) => t.kinds.map((k) => [k.key, t] as const)));
  const lastTab = tabs[tabs.length - 1];
  const place = (key: IssueKind) => {
    const kind = kindOf.get(key);
    const tab = tabOf.get(key) ?? lastTab;
    return { kind, tab: tab.key, mode: kind ? kind.mode : ("plain" as const) };
  };
  const roadmap = roadmapProject(cfg);
  const bd = (from: string, to: number) => businessDaysBetween(Date.parse(from), to, config.calendar);
  const highlight = (names: string[]) => names.filter((n) => matchesPrefix(n, cfg.labels.highlight));
  const out: IssueItem[] = [];

  for (const i of board?.open ?? []) {
    const labels = i.labels.map((l) => l.name);
    const key = issueKind(i.issueType, labels, cfg);
    const { kind, tab, mode } = place(key);
    const project = kind?.project ?? null;
    const projectItem = itemOn(i, cfg, project);
    const { group, source } = classifyAuthor(i.author, config);
    out.push({
      id: `${i.repo}#${i.number}`,
      repo: i.repo,
      number: i.number,
      title: i.title,
      url: i.url,
      author: i.author,
      group,
      groupSource: source,
      kind: key,
      kindLabel: kindLabel(kind),
      tab,
      mode,
      outcome: openOutcome(kind, i, projectItem, board, cfg),
      open: true,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      closedAt: null,
      ageDays: bd(i.createdAt, now),
      idleDays: bd(i.updatedAt, now),
      issueType: i.issueType,
      labels: i.labels,
      highlights: highlight(labels),
      reason: null,
      milestone: i.milestone,
      assignees: i.assignees,
      comments: i.comments,
      reactions: i.reactions,
      linkedPrs: i.linkedPrs,
      project,
      projectItem,
      roadmapAddedAt: itemOn(i, cfg, roadmap)?.addedAt ?? null,
    });
  }

  for (const [repo, h] of Object.entries(history?.repos ?? {})) {
    for (const [number, title, author, created, closed, reason, issueType, labels, roadmapAt] of h.rows) {
      const key = issueKind(issueType, labels, cfg);
      const { kind, tab, mode } = place(key);
      const createdAt = new Date(created * 1000).toISOString();
      const closedAt = new Date(closed * 1000).toISOString();
      const done = reason === "C";
      const reasonLabel = labels.find((l) => matchesPrefix(l, cfg.labels.closeReason));
      const { group, source } = classifyAuthor(author, config);
      out.push({
        id: `${repo}#${number}`,
        repo,
        number,
        title,
        url: `https://github.com/${repo}/issues/${number}`,
        author,
        group,
        groupSource: source,
        kind: key,
        kindLabel: kindLabel(kind),
        tab,
        mode,
        outcome: done
          ? { key: "closed_done", label: kind?.closedLabel ?? CLOSED_DONE[mode], tone: "ok", open: false }
          : { key: "closed_not_planned", label: "Closed · not planned", tone: "neutral", open: false },
        open: false,
        createdAt,
        updatedAt: null,
        closedAt,
        ageDays: bd(createdAt, closed * 1000),
        idleDays: null,
        issueType,
        labels: labels.map((name) => ({ name, color: "" })),
        highlights: highlight(labels),
        reason: reasonLabel
          ? reasonLabel.slice(cfg.labels.closeReason.find((p) => reasonLabel.toLowerCase().startsWith(p.toLowerCase()))?.length ?? 0)
          : reason === "D"
            ? "Duplicate"
            : null,
        milestone: null,
        assignees: [],
        comments: null,
        reactions: null,
        linkedPrs: [],
        project: kind?.project ?? null,
        projectItem: null,
        roadmapAddedAt: roadmapAt ? new Date(roadmapAt * 1000).toISOString() : null,
      });
    }
  }
  return out;
}
