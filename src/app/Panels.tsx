import { Suspense, lazy, useEffect, useMemo } from "react";
import { classifyAuthor } from "../core/groups";
import { findMerged } from "../subjects/pulls/insights";
import { NextStep, PanelNavContext, SidePanel, type PanelNav } from "../ui/SidePanel";
import { inRepo, useDesk, type Panel } from "./desk";
import { usePeople } from "./usePeople";

const PrDrawer = lazy(() => import("../subjects/pulls/views/PrDrawer").then((m) => ({ default: m.PrDrawer })));
const MergedDrawer = lazy(() => import("../subjects/pulls/views/MergedDrawer").then((m) => ({ default: m.MergedDrawer })));
const IssueDrawer = lazy(() => import("../subjects/issues/views/IssueDrawer").then((m) => ({ default: m.IssueDrawer })));
const DiscussionDrawer = lazy(() =>
  import("../subjects/discussions/views/DiscussionDrawer").then((m) => ({ default: m.DiscussionDrawer })),
);
const PersonDrawer = lazy(() => import("./People").then((m) => ({ default: m.PersonDrawer })));

// The one open side panel. Panels link to each other through `open`.
export function Panels({ panel, list, onStep, onClose }: { panel: Panel; list: string[]; onStep: (id: string) => void; onClose: () => void }) {
  const id = panel && "id" in panel ? panel.id : null;
  const at = id ? list.indexOf(id) : -1;
  const nav: PanelNav = at < 0 ? null : { index: at, count: list.length, go: (step) => onStep(list[(at + step + list.length) % list.length]) };
  return (
    <PanelNavContext.Provider value={nav}>
      <Suspense fallback={null}>{panel && <PanelBody panel={panel} onClose={onClose} />}</Suspense>
    </PanelNavContext.Provider>
  );
}

function PanelBody({ panel, onClose }: { panel: NonNullable<Panel>; onClose: () => void }) {
  const desk = useDesk();
  const { config, open, prs, need } = desk;
  // A panel can be the first thing a link opens, before any view asked for
  // its data.
  const openPr = panel.kind === "pr" ? prs.find((p) => p.id === panel.id) : undefined;
  const lookForMerged = panel.kind === "pr" && !openPr && !!desk.board;
  useEffect(() => {
    if (panel.kind === "issue") need(["issues"]);
    if (panel.kind === "discussion") need(["discussions"]);
    if (lookForMerged) need(["history"]);
  }, [panel.kind, lookForMerged, need]);
  const merged = useMemo(
    () => (lookForMerged && panel.kind === "pr" && desk.history ? findMerged(desk.history, config, panel.id) : null),
    [lookForMerged, panel, desk.history, config],
  );
  // Without the People view there's no person panel: a name opens the GitHub profile.
  const showPerson = (login: string) =>
    config.people.enabled ? open({ kind: "person", login }) : window.open(`https://github.com/${login}`, "_blank", "noreferrer");

  switch (panel.kind) {
    case "pr":
      if (openPr) return <PrDrawer pr={openPr} onOpenPerson={showPerson} onClose={onClose} />;
      if (merged) return <MergedDrawer pr={merged} config={config} onOpenPerson={showPerson} onClose={onClose} />;
      return (
        <Missing id={panel.id} what="Pull request" path="pull" loading={!(desk.boardError || (desk.board && (desk.history || desk.historyError)))} onClose={onClose}>
          It isn&apos;t open, and it isn&apos;t in the merged history. It may have been closed without merging.
        </Missing>
      );
    case "merged":
      return <MergedDrawer pr={panel.pr} config={config} onOpenPerson={showPerson} onClose={onClose} />;
    case "issue": {
      const issue = desk.issues.find((i) => i.id === panel.id);
      if (!issue)
        return (
          <Missing id={panel.id} what="Issue" path="issues" loading={!desk.issueError && !(desk.issuesLoaded && desk.issueHistoryLoaded)} onClose={onClose}>
            The desk doesn&apos;t track this issue.
          </Missing>
        );
      return (
        <IssueDrawer
          issue={issue}
          board={desk.issueBoard}
          config={config}
          openPrIds={new Set(prs.map((p) => p.id))}
          onOpenPr={(id) => open({ kind: "pr", id })}
          onOpenPerson={showPerson}
          onClose={onClose}
        />
      );
    }
    case "discussion": {
      const d = desk.discussions.find((x) => x.id === panel.id);
      if (!d)
        return (
          <Missing id={panel.id} what="Discussion" path="discussions" loading={!desk.discussionError && !desk.discussionsLoaded} onClose={onClose}>
            The desk doesn&apos;t track this discussion.
          </Missing>
        );
      return <DiscussionDrawer discussion={d} onOpenIssue={(id) => open({ kind: "issue", id })} onOpenPerson={showPerson} onClose={onClose} />;
    }
    case "person":
      return config.people.enabled ? <PersonPanel login={panel.login} onClose={onClose} /> : null;
  }
}

// A link to something the desk doesn't have, or doesn't have yet.
function Missing({
  id,
  what,
  path,
  loading,
  onClose,
  children,
}: {
  id: string;
  what: string;
  path: string;
  loading: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [repo, number] = id.split("#");
  return (
    <SidePanel label={`${what} ${id}`} onClose={onClose}>
      {loading ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <NextStep title={`${what} #${number} isn’t here`} url={`https://github.com/${repo}/${path}/${number}`}>
          <p>{children}</p>
        </NextStep>
      )}
    </SidePanel>
  );
}

function PersonPanel({ login, onClose }: { login: string; onClose: () => void }) {
  const desk = useDesk();
  const { config, open, prs, repo, need } = desk;
  // A person's panel lists their issues and discussions too.
  useEffect(() => need(["history", "issues", "discussions"]), [need]);
  const people = usePeople();
  const l = login.toLowerCase();
  // Someone outside the repo filter isn't in `people`; still show them.
  const person = people.find((p) => p.login.toLowerCase() === l) ?? {
    login,
    ...classifyAuthor(login, config),
    open: 0,
    merged: 0,
    openIssues: 0,
    issues: 0,
    discussions: 0,
    lastActiveAt: null,
  };
  const mine = <T extends { author: string }>(xs: T[]) => xs.filter((x) => x.author.toLowerCase() === l);
  return (
    <PersonDrawer
      person={person}
      history={desk.history}
      config={config}
      openPrs={mine(prs)}
      repo={repo || null}
      onOpenPr={(id) => open({ kind: "pr", id })}
      onOpenMerged={(pr) => open({ kind: "merged", pr })}
      issues={desk.issuesLoaded ? mine(inRepo(desk.issues, repo)) : null}
      discussions={desk.discussionBoard ? mine(inRepo(desk.discussions, repo)) : null}
      onOpenIssue={(id) => open({ kind: "issue", id })}
      onOpenDiscussion={(id) => open({ kind: "discussion", id })}
      onClose={onClose}
    />
  );
}
