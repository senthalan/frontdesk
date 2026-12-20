import { describe, expect, it } from "vitest";
import { groupRequestBody, groupRequestTitle, parseGroupRequest } from "../src/core/constants";

describe("group requests", () => {
  const people = [
    { login: "octocat", key: "core", label: "Core" },
    { login: "hubot", key: "community", label: "Community" },
  ];
  it("round-trips through title and body", () => {
    expect(parseGroupRequest(groupRequestTitle(people), groupRequestBody(people))).toEqual([
      { login: "octocat", key: "core" },
      { login: "hubot", key: "community" },
    ]);
  });
  it("falls back to a one-person title", () => {
    expect(parseGroupRequest(groupRequestTitle([people[0]]), "")).toEqual([{ login: "octocat", key: "core" }]);
  });
  it("ignores lines that don't match", () => {
    expect(parseGroupRequest("x", "- add `bad login` to **X** [x]\n- add `ok` to **X** [Bad]")).toEqual([]);
  });
});
