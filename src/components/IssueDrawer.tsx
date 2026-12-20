import type { PrDeskConfig } from "../lib/config";
import type { IssueItem, KindTab } from "../lib/issues";
import { KIND_TABS } from "../lib/issues";
import type { IssueBoard, RawProjectItem } from "../lib/snapshot";
import { GroupField } from "./Groups";
import { IssueBadges, OutcomePill } from "./Issues";
import { Avatar, AvatarStack, formatSpan } from "./Parts";
import { SidePanel } from "./SidePanel";

const KIND_LABEL: Record<IssueItem["kind"], string> = {
  bug: "Bug",
  improvement: "Improvement",
  feature: "Feature request",
  task: "Task",
  question: "Question",
  unclassified: "No type",
};

const PR_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/;

export function IssueDrawer({
  issue,
  board,
  config,
  openPrIds,
  onOpenPr,
  onOpenPerson,
  onClose,
}: {
  issue: IssueItem;
  board: IssueBoard | null;
  config: PrDeskConfig;
  // Ids ("owner/name#n") of open PRs the page has, so a linked PR opens its panel.
  openPrIds: Set<string>;
  onOpenPr: (id: string) => void;
  onOpenPerson: (login: string) => void;
  onClose: () => void;
}) {
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
  const tabLabel = (t: KindTab) => KIND_TABS.find((k) => k.key === t)?.label ?? t;
  const project = (role: "roadmap" | "triage") => board?.projects.find((p) => p.role === role) ?? null;

  return (
    <SidePanel label={`Issue ${issue.id}`} onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <a href={issue.url} target="_blank" rel="noreferrer" className="text-base font-semibold hover:underline">
          <span className="text-muted font-mono mr-1.5">#{issue.number}</span>
          {issue.title}
        </a>
        <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none" aria-label="Close">
          ×
        </button>
      </div>
      <p className="mt-1 text-xs text-muted font-mono">{issue.repo}</p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <OutcomePill outcome={issue.outcome} />
        <IssueBadges issue={issue} />
      </div>

      <dl className="mt-4 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">Kind</dt>
        <dd>
          {KIND_LABEL[issue.kind]} <span className="text-xs text-muted">· {tabLabel(issue.tab)} tab</span>
          <div className="text-xs text-muted">
            {issue.issueType ? `Issue type “${issue.issueType}”` : "No issue type"}
            {issue.kind === "unclassified" && " and no kind label"}
          </div>
        </dd>
        <dt className="text-muted">{issue.open ? "Open for" : "Took"}</dt>
        <dd>
          {formatSpan(issue.ageDays)} <span className="text-xs text-muted">business days · opened {when(issue.createdAt)}</span>
        </dd>
        {issue.closedAt && (
          <>
            <dt className="text-muted">Closed</dt>
            <dd>
              {when(issue.closedAt)}
              {issue.reason && <div className="text-xs text-muted">{issue.reason}</div>}
            </dd>
          </>
        )}
        {issue.updatedAt && (
          <>
            <dt className="text-muted">Last update</dt>
            <dd className="text-xs">{when(issue.updatedAt)}</dd>
          </>
        )}
        <dt className="text-muted">Author</dt>
        <dd>
          <button onClick={() => onOpenPerson(issue.author)} className="flex items-center gap-1.5 hover:underline" title={`Show @${issue.author}`}>
            <Avatar login={issue.author} />
            <span className="font-mono">@{issue.author}</span>
          </button>
        </dd>
        <dt className="text-muted">Group</dt>
        <dd>
          <GroupField login={issue.author} group={issue.group} source={issue.groupSource} />
        </dd>
        {config.issues?.roadmap && (issue.tab === "feature" || issue.roadmapItem) && (
          <ProjectRow
            label="Roadmap"
            item={issue.roadmapItem}
            addedAt={issue.roadmapAddedAt}
            info={project("roadmap")}
            createdAt={issue.createdAt}
          />
        )}
        {config.issues?.triage && issue.open && (issue.kind === "bug" || issue.triageItem) && (
          <ProjectRow label="Triage" item={issue.triageItem} addedAt={issue.triageItem?.addedAt ?? null} info={project("triage")} createdAt={issue.createdAt} />
        )}
        {issue.linkedPrs.length > 0 && (
          <>
            <dt className="text-muted">Linked PRs</dt>
            <dd className="flex flex-col gap-1">
              {issue.linkedPrs.map((p) => {
                const m = PR_URL.exec(p.url);
                const id = m ? `${m[1]}#${m[2]}` : null;
                const label = `${m && m[1] !== issue.repo ? m[1] : ""}#${p.number} · ${p.state.toLowerCase()}`;
                return id && openPrIds.has(id) ? (
                  <button key={p.url} onClick={() => onOpenPr(id)} className="text-left hover:underline" title="Show this pull request">
                    {label}
                  </button>
                ) : (
                  <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {label} ↗
                  </a>
                );
              })}
            </dd>
          </>
        )}
        {issue.open && (
          <>
            <dt className="text-muted">Assignees</dt>
            <dd><AvatarStack logins={issue.assignees} max={8} /></dd>
            <dt className="text-muted">Activity</dt>
            <dd className="text-xs">
              {issue.comments ?? 0} comment{issue.comments === 1 ? "" : "s"} · {issue.reactions ?? 0} reaction{issue.reactions === 1 ? "" : "s"}
            </dd>
          </>
        )}
        {issue.labels.length > 0 && (
          <>
            <dt className="text-muted">Labels</dt>
            <dd className="flex flex-wrap gap-1">
              {issue.labels.map((l) => (
                <span key={l.name} className="text-xs rounded px-1.5 py-0.5 border border-border">
                  {l.color && <span className="inline-block w-2 h-2 rounded-full mr-1 align-middle" style={{ background: `#${l.color}` }} />}
                  {l.name}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>

      {!issue.open && (
        <p className="mt-4 text-xs text-muted">Closed issues keep a short record here. Open it on GitHub for the full thread.</p>
      )}
      <a href={issue.url} target="_blank" rel="noreferrer" className="mt-6 inline-block px-3 py-1.5 rounded border border-border hover:border-muted text-sm">
        Open on GitHub ↗
      </a>
    </SidePanel>
  );
}

function ProjectRow({
  label,
  item,
  addedAt,
  info,
  createdAt,
}: {
  label: string;
  item: RawProjectItem | null;
  addedAt: string | null;
  info: IssueBoard["projects"][number] | null;
  createdAt: string;
}) {
  const name = info?.title ?? `project #${info?.number ?? "?"}`;
  const link = info?.url ? (
    <a href={info.url} target="_blank" rel="noreferrer" className="hover:underline">{name} ↗</a>
  ) : (
    <span>{name}</span>
  );
  let body: React.ReactNode;
  if (info && !info.ok) body = <span className="text-xs text-muted">Unknown — the sync couldn&apos;t read {name}</span>;
  else if (!item && addedAt) body = <span className="text-xs">Was added to {link} on {new Date(addedAt).toLocaleDateString()}</span>;
  else if (!item) body = <span className="text-xs">Not on {link}</span>;
  else {
    const days = addedAt ? (Date.parse(addedAt) - Date.parse(createdAt)) / 86_400_000 : null;
    body = (
      <div className="text-xs space-y-0.5">
        <div>{link}</div>
        {Object.entries(item.fields).map(([k, v]) => (
          <div key={k}>
            <span className="text-muted">{k}:</span> {v}
          </div>
        ))}
        {addedAt && (
          <div className="text-muted">
            added {new Date(addedAt).toLocaleDateString()}
            {days != null && days >= 0 ? ` · ${formatSpan(days)} after opening` : ""}
          </div>
        )}
      </div>
    );
  }
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd>{body}</dd>
    </>
  );
}
