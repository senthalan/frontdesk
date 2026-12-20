import { useEffect, useMemo } from "react";
import { countByGroup, inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar, SubjectTabs } from "../../../app/GroupBar";
import { useListState } from "../../../app/listState";
import { useUrlState } from "../../../app/url";
import { issueTabs } from "../derive";
import { Issues } from "./Issues";

// Kind tabs → group tabs → outcome chips → list.
export default function IssuesView() {
  const desk = useDesk();
  const { config, group, repo, need, issues, issueBoard, issueError, now, labelOf, multiRepo, open } = desk;
  useEffect(() => need(["issues"]), [need]);
  const tabs = useMemo(() => issueTabs(config.issues!), [config]);
  const [kind, setKind] = useUrlState("kind", tabs[0].key, { valid: (v) => tabs.some((t) => t.key === v), pref: "desk.kind" });
  const tab = tabs.find((t) => t.key === kind) ?? tabs[0];
  const list = useListState([group, repo, kind]);

  const inRepoItems = useMemo(() => inRepo(issues, repo), [issues, repo]);
  const items = useMemo(() => inGroup(inRepoItems.filter((i) => i.tab === kind), group), [inRepoItems, kind, group]);
  const counts = useMemo(() => countByGroup(inRepoItems, (i) => i.open && i.tab === kind), [inRepoItems, kind]);

  return (
    <>
      {/* No counts on kind tabs: the group tabs count the selected kind per
          group, and a count here read as a total when it was per group. */}
      <SubjectTabs
        label="Issue kind"
        tabs={tabs}
        value={tab.key}
        onChange={(k) => {
          setKind(k);
          list.resetOutcome();
        }}
      />
      <GroupBar counts={counts} />
      <Issues
        {...list}
        items={items}
        board={issueBoard}
        config={config}
        tab={tab}
        now={now}
        loading={!issueBoard && !issueError}
        error={issueError}
        groupLabel={labelOf}
        showGroup={group === "all"}
        showRepo={multiRepo}
        onOpen={(i) => open({ kind: "issue", id: i.id })}
      />
    </>
  );
}
