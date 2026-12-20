import { describe, expect, test } from "bun:test";
import { parseDiff } from "../src/engine/git";

describe("parseDiff", () => {
  test("extracts added lines with their file paths", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 111..222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,0 +1,2 @@",
      "+const a = 1;",
      "+const b = 2;",
      "-const old = 0;",
      "diff --git a/src/b.ts b/src/b.ts",
      "--- /dev/null",
      "+++ b/src/b.ts",
      "@@ -0,0 +1 @@",
      "+export default 1;",
    ].join("\n");

    expect(parseDiff(diff)).toEqual([
      ["src/a.ts", "const a = 1;"],
      ["src/a.ts", "const b = 2;"],
      ["src/b.ts", "export default 1;"],
    ]);
  });

  test("ignores added lines from /dev/null targets and keeps real targets", () => {
    const diff = [
      "+++ /dev/null",
      "+should be ignored",
      "+++ b/src/real.ts",
      "+kept",
    ].join("\n");

    expect(parseDiff(diff)).toEqual([["src/real.ts", "kept"]]);
  });

  test("returns empty for no additions", () => {
    expect(parseDiff("--- a/x.ts\n+++ b/x.ts\n-old\n context")).toEqual([]);
  });
});
