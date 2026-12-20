import { describe, expect, test } from "bun:test";
import { isTrivial, normalize, relPathForSurvival } from "../src/engine/repo-index";

describe("normalize", () => {
  test("collapses whitespace and trims ends", () => {
    expect(normalize("  const   x =   1;  ")).toBe("const x = 1;");
    expect(normalize("\tfoo\t\tbar\n")).toBe("foo bar");
  });

  test("returns empty string for whitespace-only input", () => {
    expect(normalize("   \t  ")).toBe("");
  });
});

describe("isTrivial", () => {
  test("rejects lines shorter than min length", () => {
    expect(isTrivial("abc", 8)).toBe(true);
    expect(isTrivial("abcdefgh", 8)).toBe(false);
  });

  test("rejects lines without letters or digits", () => {
    expect(isTrivial("--------", 1)).toBe(true);
    expect(isTrivial("} ) ] , ;", 1)).toBe(true);
    expect(isTrivial("value = 1", 1)).toBe(false);
    expect(isTrivial("café ok!!", 1)).toBe(false);
  });
});

describe("relPathForSurvival", () => {
  test("keeps relative paths as-is", () => {
    expect(relPathForSurvival("src/index.ts", "/repo")).toBe("src/index.ts");
  });

  test("returns repo-relative path for files inside repo", () => {
    expect(relPathForSurvival("/repo/src/index.ts", "/repo")).toBe("src/index.ts");
  });

  test("keeps absolute paths outside the repo", () => {
    expect(relPathForSurvival("/elsewhere/file.ts", "/repo")).toBe("/elsewhere/file.ts");
  });
});
