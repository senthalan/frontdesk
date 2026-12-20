import { useEffect, useMemo } from "react";
import { COMMUNITY } from "../core/groups";
import { ALL, useDesk } from "./desk";
import { GroupBar } from "./GroupBar";
import { usePeople } from "./usePeople";
import { People } from "./People";

// One group at a time: on People the group tabs have no "All" (a mixed list
// read as a different page); an "All" carried over from another view shows
// the default group instead. The tabs count people.
export default function PeopleView() {
  const { config, group, need, issuesLoaded, discussionBoard, open } = useDesk();
  useEffect(() => need(["history", "issues", "discussions"]), [need]);
  const people = usePeople();
  const shown = group !== ALL ? group : config.site.defaultGroup !== ALL ? config.site.defaultGroup : COMMUNITY;
  const counts = useMemo(() => {
    const c: Record<string, number> = { [ALL]: people.length };
    for (const p of people) c[p.group] = (c[p.group] ?? 0) + 1;
    return c;
  }, [people]);
  return (
    <>
      <GroupBar counts={counts} withAll={false} shown={shown} />
      <People
        people={people}
        config={config}
        group={shown}
        issues={!config.issues ? "off" : issuesLoaded ? "ready" : "loading"}
        discussions={!config.discussions ? "off" : discussionBoard ? "ready" : "loading"}
        onOpen={(login) => open({ kind: "person", login })}
      />
    </>
  );
}
