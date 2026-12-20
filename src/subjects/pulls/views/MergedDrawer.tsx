import type { PrDeskConfig } from "../../../core/config";
import { classifyAuthor } from "../../../core/groups";
import type { MonthPr } from "../insights";
import { GroupField } from "../../../app/Groups";
import { Avatar, formatHours } from "../../../ui/Parts";
import { SidePanel } from "../../../ui/SidePanel";

// A merged PR from Trends, in the same drawer as an open one, so its author's
// group can be changed the same way.
export function MergedDrawer({
  pr,
  config,
  onOpenPerson,
  onClose,
}: {
  pr: MonthPr;
  config: PrDeskConfig;
  onOpenPerson: (login: string) => void;
  onClose: () => void;
}) {
  // Re-classified against today's config, in case it changed since Trends listed it.
  const { group, source } = classifyAuthor(pr.author, config);
  const when = (sec: number) => new Date(sec * 1000).toLocaleString();

  return (
    <SidePanel label={`Pull request ${pr.repo}#${pr.number}`} onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <a href={pr.url} target="_blank" rel="noreferrer" className="text-base font-semibold hover:underline">
          <span className="text-muted font-mono mr-1.5">#{pr.number}</span>
          {pr.title}
        </a>
        <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none" aria-label="Close">
          ×
        </button>
      </div>
      <p className="mt-1 text-xs text-muted font-mono">{pr.repo}</p>
      <p className="mt-3 text-xs text-muted">Merged {when(pr.mergedAt)}.</p>

      <dl className="mt-4 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">Author</dt>
        <dd>
          <button onClick={() => onOpenPerson(pr.author)} className="flex items-center gap-1.5 hover:underline" title={`Show @${pr.author}`}>
            <Avatar login={pr.author} />
            <span className="font-mono">@{pr.author}</span>
          </button>
        </dd>
        <dt className="text-muted">Group</dt>
        <dd>
          <GroupField login={pr.author} group={group} source={source} />
        </dd>
        <dt className="text-muted">Opened</dt>
        <dd className="text-xs">{when(pr.createdAt)}</dd>
        <dt className="text-muted">Merged</dt>
        <dd className="text-xs">
          {when(pr.mergedAt)}
          {pr.mergedBy ? ` by @${pr.mergedBy}` : ""}
        </dd>
        <dt className="text-muted">First response</dt>
        <dd className="text-xs">{pr.firstResponseH == null ? "none" : `after ${formatHours(pr.firstResponseH)}`}</dd>
        <dt className="text-muted">Time to merge</dt>
        <dd className="text-xs">{formatHours(pr.timeToMergeH)}</dd>
      </dl>

      <a href={pr.url} target="_blank" rel="noreferrer" className="mt-6 inline-block px-3 py-1.5 rounded border border-border hover:border-muted text-sm">
        Open on GitHub ↗
      </a>
    </SidePanel>
  );
}
