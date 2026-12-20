import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ResultStore } from "../src/storage/results";
import type { AnalysisRun } from "../src/types";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agent-efficiency-store-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(id: string, repo: string, agent: string, useful: number): AnalysisRun {
  return {
    id,
    repo,
    agent,
    agentLabel: agent,
    startedAt: "2026-01-01T10:00:00.000Z",
    finishedAt: "2026-01-01T10:00:01.000Z",
    durationMs: 1000,
    status: "ok",
    error: null,
    result: {
      agent,
      repo,
      sources: ["codex"],
      project_id: "codex",
      sessions_analysed: 1,
      sessions_with_agent_turns: 1,
      turns_with_changes: 1,
      lines_added_total: useful,
      lines_counted: useful,
      useful,
      useless: 0,
      trivial_ignored: 0,
      ratio_useful: 1,
      elapsed_seconds: 1,
    },
  };
}

describe("ResultStore", () => {
  test("saves and loads a full run", async () => {
    const store = new ResultStore(dir);
    const original = run("run-1", "/repo/a", "codex", 5);
    await store.save(original);

    const loaded = await store.load("run-1");
    expect(loaded).toEqual(original);
  });

  test("load returns null for missing run", async () => {
    const store = new ResultStore(dir);
    expect(await store.load("missing")).toBeNull();
  });

  test("loadIndex keeps the latest entry per (repo, agent) pair", async () => {
    const store = new ResultStore(dir);
    await store.save(run("run-1", "/repo/a", "codex", 1));
    await store.save(run("run-2", "/repo/a", "codex", 9)); // same pair, newer
    await store.save(run("run-3", "/repo/a", "other", 3));
    await store.save(run("run-4", "/repo/b", "codex", 4));

    const index = await store.loadIndex();
    expect(index.size).toBe(3);

    const samePair = index.get("/repo/a\u0000codex");
    expect(samePair?.id).toBe("run-2");
    expect(samePair?.useful).toBe(9);

    expect(index.get("/repo/a\u0000other")?.id).toBe("run-3");
    expect(index.get("/repo/b\u0000codex")?.id).toBe("run-4");
  });
});
