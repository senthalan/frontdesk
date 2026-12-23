import { useEffect } from "react";
import { COMMUNITY } from "../core/groups";
import { ALL, useDesk } from "./desk";
import { GroupBar } from "./GroupBar";
import { usePeople } from "./usePeople";
import { People } from "./People";

// One group at a time: on People the group filter has no "All" (a mixed list
// read as a different page); an "All" carried over from another view shows
// the default group instead.
export default function PeopleView() {
  const { config, group, need, issuesLoaded, discussionBoard, open } = useDesk();
  useEffect(() => need(["history", "issues", "discussions"]), [need]);
  const people = usePeople();
  const shown = group !== ALL ? group : config.site.defaultGroup !== ALL ? config.site.defaultGroup : COMMUNITY;
  return (
    <>
      <GroupBar withAll={false} shown={shown} />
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
