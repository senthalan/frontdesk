import { Suspense, lazy, useEffect } from "react";
import { classifyAuthor } from "../core/groups";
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
export function Panels({ panel, onClose }: { panel: Panel; onClose: () => void }) {
  return <Suspense fallback={null}>{panel && <PanelBody panel={panel} onClose={onClose} />}</Suspense>;
}

function PanelBody({ panel, onClose }: { panel: NonNullable<Panel>; onClose: () => void }) {
  const desk = useDesk();
  const { config, open, prs } = desk;
  // Without the People view there's no person panel: a name opens the GitHub profile.
  const showPerson = (login: string) =>
    config.people.enabled ? open({ kind: "person", login }) : window.open(`https://github.com/${login}`, "_blank", "noreferrer");

  switch (panel.kind) {
    case "pr": {
      const pr = prs.find((p) => p.id === panel.id);
      return pr ? <PrDrawer pr={pr} onOpenPerson={showPerson} onClose={onClose} /> : null;
    }
    case "merged":
      return <MergedDrawer pr={panel.pr} config={config} onOpenPerson={showPerson} onClose={onClose} />;
    case "issue": {
      const issue = desk.issues.find((i) => i.id === panel.id);
      return issue ? (
        <IssueDrawer
          issue={issue}
          board={desk.issueBoard}
          config={config}
          openPrIds={new Set(prs.map((p) => p.id))}
          onOpenPr={(id) => open({ kind: "pr", id })}
          onOpenPerson={showPerson}
          onClose={onClose}
        />
      ) : null;
    }
    case "discussion": {
      const d = desk.discussions.find((x) => x.id === panel.id);
      return d ? (
        <DiscussionDrawer discussion={d} onOpenIssue={(id) => open({ kind: "issue", id })} onOpenPerson={showPerson} onClose={onClose} />
      ) : null;
    }
    case "person":
      return config.people.enabled ? <PersonPanel login={panel.login} onClose={onClose} /> : null;
  }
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
