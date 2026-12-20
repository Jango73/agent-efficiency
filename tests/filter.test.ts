import { describe, expect, test } from "bun:test";
import { KNOWN_MODES, matchesCodexTurn, matchesOpencodeTurn } from "../src/engine/filter";

describe("matchesOpencodeTurn", () => {
  test("known mode matches only the agent field", () => {
    expect(KNOWN_MODES.has("build")).toBe(true);
    expect(matchesOpencodeTurn("build", "build", "openai/gpt-5")).toBe(true);
    expect(matchesOpencodeTurn("build", "plan", "openai/gpt-5")).toBe(false);
    expect(matchesOpencodeTurn("build", null, "build")).toBe(false);
  });

  test("provider/model filter matches only the model key", () => {
    expect(matchesOpencodeTurn("openai/gpt-5", "build", "openai/gpt-5")).toBe(true);
    expect(matchesOpencodeTurn("openai/gpt-5", "openai/gpt-5", "anthropic/claude")).toBe(false);
    expect(matchesOpencodeTurn("openai/gpt-5", "build", null)).toBe(false);
  });

  test("bare custom value matches either agent or model", () => {
    expect(matchesOpencodeTurn("my-agent", "my-agent", "openai/gpt-5")).toBe(true);
    expect(matchesOpencodeTurn("my-agent", "build", "my-agent")).toBe(true);
    expect(matchesOpencodeTurn("my-agent", "build", "openai/gpt-5")).toBe(false);
  });
});

describe("matchesCodexTurn", () => {
  test("codex and known modes match any codex turn", () => {
    expect(matchesCodexTurn("codex", "gpt-5")).toBe(true);
    expect(matchesCodexTurn("build", "gpt-5")).toBe(true);
  });

  test("provider/model filter matches codex model only", () => {
    expect(matchesCodexTurn("openai/gpt-5", "openai/gpt-5")).toBe(true);
    expect(matchesCodexTurn("openai/gpt-5", "openai/gpt-4.1")).toBe(false);
  });

  test("bare non-mode filter matches codex turns (no agent field)", () => {
    expect(matchesCodexTurn("anything-else", "gpt-5")).toBe(true);
  });
});
