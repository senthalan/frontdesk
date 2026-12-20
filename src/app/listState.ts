// The outcome / sort / page / search state shared by the issue and discussion
// lists. Outcome, sort and page are in the URL; changing the group, repo or
// tab goes back to page 1.

import { useEffect, useRef, useState } from "react";
import { LIST_SORTS, type ListSort } from "../ui/Parts";
import { useUrlState } from "./url";

export function useListState(resetOn: unknown[]) {
  const [outcome, setOutcomeRaw] = useUrlState("outcome", "");
  const [sort, setSortRaw] = useUrlState("sort", "oldest", { valid: (v) => LIST_SORTS.some((s) => s.key === v) });
  const [pageS, setPageS] = useUrlState("page", "1", { valid: (v) => Number(v) >= 1 });
  const [search, setSearchRaw] = useState("");
  const page = Math.max(1, Number(pageS) || 1);
  const setPage = (p: number) => setPageS(String(p));

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setPageS("1");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, resetOn);

  return {
    outcome: outcome || null,
    onOutcome: (o: string | null) => {
      setOutcomeRaw(o ?? "");
      setPage(1);
    },
    sort: sort as ListSort,
    onSort: (s: ListSort) => {
      setSortRaw(s);
      setPage(1);
    },
    page,
    onPage: setPage,
    search,
    onSearch: (s: string) => {
      setSearchRaw(s);
      setPage(1);
    },
    resetOutcome: () => setOutcomeRaw(""),
  };
}
