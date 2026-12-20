import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeRepo } from "../src/engine";

const ORIGINAL_ENV = {
  CODEX_SESSIONS: process.env.CODEX_SESSIONS,
  OPENCODE_DB: process.env.OPENCODE_DB,
  OPENCODE_SNAPSHOT: process.env.OPENCODE_SNAPSHOT,
};

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "agent-efficiency-test-"));
});

afterEach(async () => {
  process.env.CODEX_SESSIONS = ORIGINAL_ENV.CODEX_SESSIONS;
  process.env.OPENCODE_DB = ORIGINAL_ENV.OPENCODE_DB;
  process.env.OPENCODE_SNAPSHOT = ORIGINAL_ENV.OPENCODE_SNAPSHOT;
  await rm(tempRoot, { recursive: true, force: true });
});

describe("analyzeRepo (codex sessions)", () => {
  test("counts surviving and non-surviving added lines from apply_patch", async () => {
    const repo = join(tempRoot, "repo");
    const sessions = join(tempRoot, "sessions");
    await mkdir(repo, { recursive: true });
    await mkdir(sessions, { recursive: true });

    // Current repo content: first line survives, second does not.
    await writeFile(
      join(repo, "hello.ts"),
      "export const hello = 1;\nconst stillHere = true;\n",
      "utf8",
    );

    const patch = [
      "*** Begin Patch",
      "*** Update File: hello.ts",
      "@@",
      "+export const hello = 1;",
      "+const goneValue = 99999;",
      "+x = 1",
      "*** End Patch",
    ].join("\n");

    const session = [
      JSON.stringify({
        type: "session_meta",
        payload: { id: "session-1", cwd: repo },
      }),
      JSON.stringify({
        type: "turn_context",
        payload: { model: "openai/gpt-5" },
      }),
      JSON.stringify({
        type: "response_item",
        payload: { type: "custom_tool_call", name: "apply_patch", input: patch },
      }),
    ].join("\n");

    await writeFile(join(sessions, "rollout-1.jsonl"), `${session}\n`, "utf8");

    process.env.CODEX_SESSIONS = sessions;
    process.env.OPENCODE_DB = join(tempRoot, "missing-opencode.db");
    process.env.OPENCODE_SNAPSHOT = join(tempRoot, "missing-snapshots");

    const result = await analyzeRepo({ repo, agent: "codex" });

    expect(result.sources).toEqual(["codex"]);
    expect(result.sessions_analysed).toBe(1);
    expect(result.sessions_with_agent_turns).toBe(1);
    expect(result.turns_with_changes).toBe(1);
    expect(result.lines_added_total).toBe(3);
    expect(result.trivial_ignored).toBe(1);
    expect(result.useful).toBe(1);
    expect(result.useless).toBe(1);
    expect(result.lines_counted).toBe(2);
    expect(result.ratio_useful).toBe(0.5);
    expect(result.project_id).toBe("codex");

    expect(result.per_file).toEqual({
      "hello.ts": { added: 2, useful: 1, useless: 1 },
    });
    expect(result.per_session).toEqual({
      "session-1": { added: 2, useful: 1, useless: 1, trivial: 1 },
    });
  });

  test("respects the agent filter for codex model", async () => {
    const repo = join(tempRoot, "repo");
    const sessions = join(tempRoot, "sessions");
    await mkdir(repo, { recursive: true });
    await mkdir(sessions, { recursive: true });
    await writeFile(join(repo, "hello.ts"), "export const hello = 1;\n", "utf8");

    const patch = [
      "*** Begin Patch",
      "*** Update File: hello.ts",
      "@@",
      "+export const hello = 1;",
      "*** End Patch",
    ].join("\n");

    const session = [
      JSON.stringify({ type: "session_meta", payload: { id: "s2", cwd: repo } }),
      JSON.stringify({ type: "turn_context", payload: { model: "openai/gpt-4.1" } }),
      JSON.stringify({
        type: "response_item",
        payload: { type: "custom_tool_call", name: "apply_patch", input: patch },
      }),
    ].join("\n");
    await writeFile(join(sessions, "rollout-2.jsonl"), `${session}\n`, "utf8");

    process.env.CODEX_SESSIONS = sessions;
    process.env.OPENCODE_DB = join(tempRoot, "missing-opencode.db");
    process.env.OPENCODE_SNAPSHOT = join(tempRoot, "missing-snapshots");

    const result = await analyzeRepo({ repo, agent: "openai/gpt-5" });
    expect(result.turns_with_changes).toBe(0);
    expect(result.lines_added_total).toBe(0);
    expect(result.lines_counted).toBe(0);
  });
});
