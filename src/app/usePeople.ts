import { useMemo } from "react";
import { inRepo, useDesk } from "./desk";
import { listPeople } from "./listPeople";

// Everyone in the current repo filter (see listPeople), for People and the
// person panel.
export function usePeople() {
  const { config, repo, prs, history, issues, issuesLoaded, discussions, discussionBoard } = useDesk();
  return useMemo(
    () =>
      listPeople(
        config,
        history,
        prs,
        repo || null,
        issuesLoaded ? inRepo(issues, repo) : null,
        discussionBoard ? inRepo(discussions, repo) : null,
      ),
    [config, history, prs, repo, issues, issuesLoaded, discussions, discussionBoard],
  );
}
