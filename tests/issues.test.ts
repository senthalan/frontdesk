import { describe, expect, it } from "vitest";
import { issueKind } from "../src/subjects/issues/derive";
import { config } from "./load";

const cfg = config.issues!;

describe("issue kind", () => {
  it("type wins over a conflicting label", () => {
    expect(issueKind("Task", ["Type/Improvement"], cfg)).toBe("task");
  });
  it("labels when there's no type", () => {
    expect(issueKind(null, ["Type/Improvement"], cfg)).toBe("improvement");
    expect(issueKind(null, ["type/bug"], cfg)).toBe("bug");
  });
  it("unclassified otherwise", () => {
    expect(issueKind(null, ["docs"], cfg)).toBe("unclassified");
  });
});
