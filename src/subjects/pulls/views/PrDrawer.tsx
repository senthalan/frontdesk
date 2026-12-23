import { useState } from "react";
import { useDesk } from "../../../app/desk";
import { GroupField } from "../../../app/Groups";
import { AvatarStack, Avatar, formatSpan } from "../../../ui/Parts";
import { NextStep, PanelMore, PanelTitle, SidePanel } from "../../../ui/SidePanel";
import { STAGE_HINTS, type DerivedPr } from "../derive";
import { isUnassigned, prDue, prNeed, prWho } from "../queue";
import { PrBadges, StagePill, TONE_TEXT, eventLabel } from "./parts";

const EVENTS = 6;
const CHECKS: Record<string, string> = { SUCCESS: "Passing", FAILURE: "Failing", ERROR: "Failing", PENDING: "Running", EXPECTED: "Running" };

export function PrDrawer({ pr, onOpenPerson, onClose }: { pr: DerivedPr; onOpenPerson: (login: string) => void; onClose: () => void }) {
  const { labelOf } = useDesk();
  const [allEvents, setAllEvents] = useState(false);
  const events = pr.timeline.slice().reverse();
  const when = (iso: string) => new Date(iso).toLocaleString();
  const due = prDue(pr);
  const wait = formatSpan(pr.onUs ? pr.waitingBusinessDays : pr.waitingDays);

  return (
    <SidePanel label={`Pull request ${pr.id}`} onClose={onClose}>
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
      <NextStep title={prNeed(pr)} url={pr.url}>
        <p>
          {wait} waiting, <span className={TONE_TEXT[due.tone]}>{due.text}</span>
          {pr.slaDays != null && <span className="text-muted"> ({pr.slaDays}-day target)</span>}
        </p>
        <p className="text-muted">{isUnassigned(pr) ? "No reviewer has been asked." : prWho(pr) || STAGE_HINTS[pr.stage]}</p>
      </NextStep>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <StagePill stage={pr.stage} />
        <PrBadges pr={pr} />
      </div>
      <p className="mt-1.5 text-xs text-muted">{STAGE_HINTS[pr.stage]}</p>

      <dl className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] gap-y-2 text-sm">
        {pr.since && (
          <>
            <dt className="text-muted">Since</dt>
            <dd>{when(pr.since)}</dd>
          </>
        )}
        {pr.conflictSince ? (
          <>
            <dt className="text-muted">Conflict</dt>
            <dd>since {when(pr.conflictSince)}</dd>
          </>
        ) : (
          pr.conflictResolvedAt && (
            <>
              <dt className="text-muted">Conflict</dt>
              <dd>resolved {when(pr.conflictResolvedAt)}</dd>
            </>
          )
        )}
        <dt className="text-muted">Checks</dt>
        <dd>{pr.ciState ? CHECKS[pr.ciState] ?? pr.ciState.toLowerCase() : "None"}</dd>
        <dt className="text-muted">Size</dt>
        <dd>
          <span className="text-ok-fg">+{pr.additions}</span> <span className="text-danger-fg">−{pr.deletions}</span>
        </dd>
        <dt className="text-muted">Approved</dt>
        <dd><Names logins={pr.approvers} /></dd>
        <dt className="text-muted">Reviewed</dt>
        <dd><Names logins={pr.reviewers} /></dd>
        <dt className="text-muted">Asked</dt>
        <dd><Names logins={pr.requestedReviewers} /></dd>
        <dt className="text-muted">Commented</dt>
        <dd><Names logins={pr.commenters} /></dd>
        {pr.labels.length > 0 && (
          <>
            <dt className="text-muted">Labels</dt>
            <dd className="flex flex-wrap gap-1">
              {pr.labels.map((l) => (
                <span key={l.name} className="text-xs rounded px-1.5 py-0.5 border border-border">
                  <span className="inline-block w-2 h-2 rounded-full mr-1 align-middle" style={{ background: `#${l.color}` }} />
                  {l.name}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>

      {events.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 text-sm font-semibold">Latest activity</h3>
          <ol className="relative border-l border-border ml-1.5 space-y-2.5">
            {(allEvents ? events : events.slice(0, EVENTS)).map((e, i) => {
              const { text, side } = eventLabel(e, pr.author);
              const dot = side === "author" ? "bg-violet-border" : side === "reviewer" ? "bg-info-border" : "bg-border";
              return (
                <li key={i} className="pl-4 relative">
                  <span className={`absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full ${dot}`} />
                  <div className="text-sm">{text}</div>
                  <div className="text-xs text-muted">{when(e.at)}</div>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted">
            <span className="inline-block w-2 h-2 rounded-full bg-violet-border mr-1" />author side
            <span className="inline-block w-2 h-2 rounded-full bg-info-border ml-3 mr-1" />reviewer side
            {events.length > EVENTS && (
              <button onClick={() => setAllEvents(!allEvents)} className="ml-3 text-accent hover:underline">
                {allEvents ? "Show less" : `Show all ${events.length}`}
              </button>
            )}
          </p>
        </>
      )}

      <PanelMore summary={`Author’s group: ${labelOf(pr.group)}`}>
        <GroupField login={pr.author} group={pr.group} source={pr.groupSource} />
      </PanelMore>
    </SidePanel>
  );
}

function Names({ logins }: { logins: string[] }) {
  if (!logins.length) return <span className="text-muted">Nobody yet</span>;
  if (logins.length > 4) return <AvatarStack logins={logins} max={10} />;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {logins.map((l) => (
        <span key={l} className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
          <Avatar login={l} size={16} />
          {l}
        </span>
      ))}
    </span>
  );
}
