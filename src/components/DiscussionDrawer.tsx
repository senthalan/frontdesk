import type { DiscussionItem } from "../lib/discussions";
import { GroupField } from "./Groups";
import { OutcomePill } from "./Issues";
import { Avatar, AvatarStack, formatSpan } from "./Parts";
import { SidePanel } from "./SidePanel";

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
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
  return (
    <SidePanel label={`Discussion ${d.id}`} onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <a href={d.url} target="_blank" rel="noreferrer" className="text-base font-semibold hover:underline">
          <span className="text-muted font-mono mr-1.5">#{d.number}</span>
          {d.title}
        </a>
        <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none" aria-label="Close">
          ×
        </button>
      </div>
      <p className="mt-1 text-xs text-muted font-mono">{d.repo} · {d.category}</p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <OutcomePill outcome={d.outcome} />
        {d.reason && <span className="text-xs text-muted">closed as {d.reason.toLowerCase()}</span>}
      </div>
      <p className="mt-2 text-xs text-muted">{MODE_HINT[d.mode]}</p>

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
        <dt className="text-muted">Author</dt>
        <dd>
          <button onClick={() => onOpenPerson(d.author)} className="flex items-center gap-1.5 hover:underline" title={`Show @${d.author}`}>
            <Avatar login={d.author} />
            <span className="font-mono">@{d.author}</span>
          </button>
        </dd>
        <dt className="text-muted">Group</dt>
        <dd>
          <GroupField login={d.author} group={d.group} source={d.groupSource} />
        </dd>
        <dt className="text-muted">Replies</dt>
        <dd className="text-xs">
          {d.replyCount} from others
          {d.firstReplyAt && <div className="text-muted">first {when(d.firstReplyAt)} · last {when(d.lastReplyAt)}</div>}
        </dd>
        <dt className="text-muted">Replied</dt>
        <dd><AvatarStack logins={d.repliers} max={8} /></dd>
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

      <a href={d.url} target="_blank" rel="noreferrer" className="mt-6 inline-block px-3 py-1.5 rounded border border-border hover:border-muted text-sm">
        Open on GitHub ↗
      </a>
    </SidePanel>
  );
}
