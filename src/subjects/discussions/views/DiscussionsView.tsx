import { useEffect, useMemo } from "react";
import { inGroup, inRepo, useDesk } from "../../../app/desk";
import { GroupBar, SubjectTabs } from "../../../app/GroupBar";
import { useListState } from "../../../app/listState";
import { useUrlState } from "../../../app/url";
import { Discussions } from "./Discussions";

// Category tabs → outcome chips → list (the group filter is in the header).
export default function DiscussionsView() {
  const { config, group, repo, need, discussions, discussionsLoaded, discussionError, now, labelOf, multiRepo } = useDesk();
  useEffect(() => need(["discussions"]), [need]);
  const categories = useMemo(() => Object.keys(config.discussions?.categories ?? {}), [config]);
  const [category, setCategory] = useUrlState("category", categories[0] ?? "", { valid: (v) => categories.includes(v) });
  const list = useListState([group, repo, category]);

  const inRepoItems = useMemo(() => inRepo(discussions, repo), [discussions, repo]);
  const items = useMemo(() => inGroup(inRepoItems.filter((d) => d.category === category), group), [inRepoItems, category, group]);

  return (
    <>
      <SubjectTabs
        label="Discussion category"
        tabs={categories.map((c) => ({ key: c, label: c }))}
        value={category}
        onChange={(c) => {
          setCategory(c);
          list.resetOutcome();
        }}
      />
      <GroupBar />
      <Discussions
        {...list}
        items={items}
        config={config}
        category={category}
        now={now}
        loading={!discussionsLoaded}
        error={discussionError}
        groupLabel={labelOf}
        showGroup={group === "all"}
        showRepo={multiRepo}
      />
    </>
  );
}
