import { describe, expect, test } from "bun:test";
import { buildSummary, formatPercent, summarizeRun } from "../src/analysis/summary";
import type { AnalysisRun } from "../src/types";

function makeRun(overrides: Partial<AnalysisRun> = {}): AnalysisRun {
  return {
    id: "run-1",
    repo: "/tmp/my-repo",
    agent: "codex",
    agentLabel: "codex",
    startedAt: "2026-01-01T10:00:00.000Z",
    finishedAt: "2026-01-01T10:00:01.500Z",
    durationMs: 1500,
    status: "ok",
    error: null,
    result: {
      agent: "codex",
      repo: "/tmp/my-repo",
      sources: ["codex"],
      project_id: "codex",
      sessions_analysed: 2,
      sessions_with_agent_turns: 1,
      turns_with_changes: 3,
      lines_added_total: 10,
      lines_counted: 8,
      useful: 6,
      useless: 2,
      trivial_ignored: 2,
      ratio_useful: 0.75,
      elapsed_seconds: 1.5,
      per_file: {
        "src/a.ts": { added: 5, useful: 4, useless: 1 },
        "src/b.ts": { added: 3, useful: 2, useless: 1 },
      },
      per_session: {
        "session-1": { added: 8, useful: 6, useless: 2, trivial: 2 },
      },
    },
    ...overrides,
  };
}

describe("formatPercent", () => {
  test("formats ratio as percentage", () => {
    expect(formatPercent(0.756, 10)).toBe("75.6%");
  });

  test("returns n/a when there is no counted total", () => {
    expect(formatPercent(0, 0)).toBe("n/a");
  });
});

describe("buildSummary", () => {
  test("builds a completed summary with metrics and top lists", () => {
    const view = buildSummary(makeRun());
    expect(view.title).toBe("codex @ my-repo");
    expect(view.status).toBe("Completed");
    expect(view.statusKind).toBe("ok");
    expect(view.ratio).toBe(0.75);
    expect(view.metrics.find((m) => m.label === "Useful lines")?.value).toBe("6");
    expect(view.metrics.find((m) => m.label === "Sources")?.value).toBe("codex");
    expect(view.files[0]).toContain("src/a.ts");
    expect(view.sessions[0]).toContain("session-1");
    expect(view.hasDetails).toBe(true);
  });

  test("builds a failed summary when result is missing", () => {
    const view = buildSummary(
      makeRun({ status: "error", result: null, error: "boom" }),
    );
    expect(view.status).toBe("Failed");
    expect(view.statusDetail).toBe("boom");
    expect(view.ratio).toBeNull();
    expect(view.metrics).toEqual([]);
    expect(view.hasDetails).toBe(false);
  });

  test("builds a cancelled summary", () => {
    const view = buildSummary(makeRun({ status: "cancelled", result: null, error: null }));
    expect(view.status).toBe("Cancelled");
    expect(view.statusDetail).toBe("Analysis cancelled.");
  });
});

describe("summarizeRun", () => {
  test("renders human-readable clipboard text", () => {
    const text = summarizeRun(makeRun());
    expect(text).toContain("Agent Efficiency — codex @ my-repo");
    expect(text).toContain("Codebase: /tmp/my-repo");
    expect(text).toContain("Agent: codex");
    expect(text).toContain("Useful ratio: 75.0% (6 / 8)");
    expect(text).toContain("Top files (useful / added):");
    expect(text).toContain("Top sessions:");
  });
});
