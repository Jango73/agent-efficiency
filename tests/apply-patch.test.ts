import { describe, expect, test } from "bun:test";
import { parseApplyPatch } from "../src/engine/apply-patch";

describe("parseApplyPatch", () => {
  test("extracts added lines from add and update hunks", () => {
    const patch = [
      "*** Begin Patch",
      "*** Add File: src/new.ts",
      "@@",
      "+export const x = 1;",
      "+export const y = 2;",
      "*** Update File: src/existing.ts",
      "@@",
      "-old line",
      "+new line",
      "+another line",
      " context line",
      "*** End Patch",
    ].join("\n");

    expect(parseApplyPatch(patch)).toEqual([
      ["src/new.ts", "export const x = 1;"],
      ["src/new.ts", "export const y = 2;"],
      ["src/existing.ts", "new line"],
      ["src/existing.ts", "another line"],
    ]);
  });

  test("ignores deleted files and end-of-file markers outside hunks", () => {
    const patch = [
      "*** Begin Patch",
      "*** Delete File: src/old.ts",
      "+should not be counted",
      "*** Update File: src/keep.ts",
      "@@",
      "+kept line",
      "*** End Patch",
      "+outside patch",
    ].join("\n");

    expect(parseApplyPatch(patch)).toEqual([["src/keep.ts", "kept line"]]);
  });

  test("handles move target as current file and ignores +++ header lines", () => {
    const patch = [
      "*** Begin Patch",
      "*** Update File: src/a.ts",
      "*** Move to: src/b.ts",
      "@@",
      "+++ not a file header",
      "+moved content",
      "*** End Patch",
    ].join("\n");

    expect(parseApplyPatch(patch)).toEqual([["src/b.ts", "moved content"]]);
  });

  test("returns empty array for non-patch text", () => {
    expect(parseApplyPatch("just some text\n+looks like add but no patch")).toEqual([]);
  });
});
