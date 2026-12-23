import type { DeskConfig } from "../../../core/config";
import { durationText } from "../../../core/format";
import { classifyAuthor, groupLabel } from "../../../core/groups";
import type { MergedPr } from "../insights";
import { GroupField } from "../../../app/Groups";
import { NextStep, PanelMore, PanelTitle, SidePanel } from "../../../ui/SidePanel";

// A merged PR: from Insights, a person, or a link to a PR that has since
// merged. Same layout as an open one.
export function MergedDrawer({
  pr,
  config,
  onOpenPerson,
  onClose,
}: {
  pr: MergedPr;
  config: DeskConfig;
  onOpenPerson: (login: string) => void;
  onClose: () => void;
}) {
  // Re-classified against today's config, in case it changed since it was listed.
  const { group, source } = classifyAuthor(pr.author, config);
  const when = (sec: number) => new Date(sec * 1000).toLocaleString();

  return (
    <SidePanel label={`Pull request ${pr.repo}#${pr.number}`} onClose={onClose}>
      <PanelTitle
        number={pr.number}
        title={pr.title}
        meta={
          <>
            by{" "}
            <button onClick={() => onOpenPerson(pr.author)} className="hover:underline" title={`Show @${pr.author}`}>
              {pr.author}
            </button>{" "}
            in {pr.repo}
          </>
        }
      />
      <NextStep title="Merged" url={pr.url}>
        <p>
          {when(pr.mergedAt)}
          {pr.mergedBy ? ` by ${pr.mergedBy}` : ""}
        </p>
      </NextStep>

      <dl className="mt-5 grid grid-cols-[110px_minmax(0,1fr)] gap-y-2 text-sm">
        <dt className="text-muted">Opened</dt>
        <dd>{when(pr.createdAt)}</dd>
        <dt className="text-muted">First response</dt>
        <dd>{pr.firstResponseH == null ? "None before it was merged" : `After ${durationText(pr.firstResponseH)}`}</dd>
        <dt className="text-muted">Time to merge</dt>
        <dd>{durationText(pr.timeToMergeH)}</dd>
      </dl>

      <PanelMore summary={`Author’s group: ${groupLabel(config, group)}`}>
        <GroupField login={pr.author} group={group} source={source} />
      </PanelMore>
    </SidePanel>
  );
}
