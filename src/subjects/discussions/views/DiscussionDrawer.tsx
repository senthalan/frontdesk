import type { DiscussionItem } from "../derive";
import { useDesk } from "../../../app/desk";
import { GroupField } from "../../../app/Groups";
import { discussionNeed } from "../followup";
import { AvatarStack, OutcomePill, formatSpan } from "../../../ui/Parts";
import { NextStep, PanelMore, PanelTitle, SidePanel } from "../../../ui/SidePanel";

const MODE_HINT: Record<DiscussionItem["mode"], string> = {
  answer: "Judged by whether an answer was accepted",
  idea: "Judged by whether a comment or reply links an issue",
  list: "Judged by whether anyone but the author replied",
};

export function DiscussionDrawer({
  discussion: d,
  onOpenIssue,
  onOpenPerson,
  onClose,
}: {
  discussion: DiscussionItem;
  onOpenIssue: (id: string) => void;
  onOpenPerson: (login: string) => void;
  onClose: () => void;
}) {
  const { labelOf } = useDesk();
  const step = discussionNeed(d);
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
  return (
    <SidePanel label={`Discussion ${d.id}`} onClose={onClose}>
      <PanelTitle
        number={d.number}
        title={d.title}
        meta={
          <>
            by{" "}
            <button onClick={() => onOpenPerson(d.author)} className="hover:underline" title={`Show @${d.author}`}>
              {d.author}
            </button>{" "}
            in {d.repo}
          </>
        }
      />
      <NextStep title={step.need} url={d.url}>
        <p>{step.next}</p>
      </NextStep>
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <OutcomePill outcome={d.outcome} />
        {d.reason && <span className="text-xs text-muted">closed as {d.reason.toLowerCase()}</span>}
      </div>
      <p className="mt-1.5 text-xs text-muted">{MODE_HINT[d.mode]}</p>

      <dl className="mt-4 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">{d.open ? "Open for" : "Was open"}</dt>
        <dd>
          {formatSpan(d.ageDays)} <span className="text-xs text-muted">business days · posted {when(d.createdAt)}</span>
        </dd>
        {d.closedAt && (
          <>
            <dt className="text-muted">Closed</dt>
            <dd className="text-xs">{when(d.closedAt)}</dd>
          </>
        )}
        {d.answeredAt && (
          <>
            <dt className="text-muted">Answered</dt>
            <dd className="text-xs">
              {when(d.answeredAt)}
              {d.answeredBy && <> by <button onClick={() => onOpenPerson(d.answeredBy!)} className="font-mono hover:underline">@{d.answeredBy}</button></>}
            </dd>
          </>
        )}
        <dt className="text-muted">Category</dt>
        <dd>{d.category}</dd>
        <dt className="text-muted">Replies</dt>
        <dd className="text-xs">
          {d.replyCount} from others
          {d.firstReplyAt && <div className="text-muted">first {when(d.firstReplyAt)} · last {when(d.lastReplyAt)}</div>}
        </dd>
        <dt className="text-muted">Replied</dt>
        <dd>{d.repliers.length ? <AvatarStack logins={d.repliers} max={8} /> : <span className="text-muted">Nobody yet</span>}</dd>
        {(d.linked.length > 0 || d.otherRefs.length > 0) && (
          <>
            <dt className="text-muted">Linked issues</dt>
            <dd className="flex flex-col gap-1.5">
              {d.linked.map((i) => (
                <button key={i.id} onClick={() => onOpenIssue(i.id)} className="text-left hover:underline" title="Show this issue">
                  <span className="font-mono text-xs text-muted mr-1">#{i.number}</span>
                  {i.title}
                  <div className="mt-0.5"><OutcomePill outcome={i.outcome} /></div>
                </button>
              ))}
              {d.otherRefs.length > 0 && (
                <span className="text-xs text-muted">
                  Also mentions {d.otherRefs.map((n) => `#${n}`).join(", ")}
                  {d.linked.length ? " (PRs or discussions)" : ""}
                </span>
              )}
            </dd>
          </>
        )}
        <dt className="text-muted">Upvotes</dt>
        <dd className="text-xs">{d.upvotes}</dd>
      </dl>

      <PanelMore summary={`Author’s group: ${labelOf(d.group)}`}>
        <GroupField login={d.author} group={d.group} source={d.groupSource} />
      </PanelMore>
    </SidePanel>
  );
}
