import { stat } from "node:fs/promises";
import { describeError } from "../config";
import { engineScript } from "../paths";
import type { EngineResult } from "../types";

export type EngineOutcome =
  | { status: "ok"; result: EngineResult }
  | { status: "error"; error: string }
  | { status: "cancelled"; error: string };

export interface EngineOptions {
  repo: string;
  agent: string;
  scriptPath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * Runs the existing Python analysis engine and returns its JSON result.
 * The engine stays the single source of truth for the analysis itself.
 */
export async function runEngine(options: EngineOptions): Promise<EngineOutcome> {
  const script = options.scriptPath ?? engineScript();
  const python = process.env.AGENT_EFFICIENCY_PYTHON?.trim() || "python3";

  const repoInfo = await stat(options.repo).catch(() => null);
  if (!repoInfo || !repoInfo.isDirectory()) {
    return { status: "error", error: `Codebase not found: ${options.repo}` };
  }

  const scriptInfo = await stat(script).catch(() => null);
  if (!scriptInfo || !scriptInfo.isFile()) {
    return { status: "error", error: `Analysis engine not found: ${script}` };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timedOut = false;
  let cancelled = false;

  try {
    const child = Bun.spawn({
      cmd: [python, script, "--repo", options.repo, "--agent", options.agent, "--json", "--details"],
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });

    const onAbort = (): void => {
      cancelled = true;
      child.kill();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    try {
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);

      if (cancelled) {
        return { status: "cancelled", error: "Analysis cancelled." };
      }
      if (timedOut) {
        return {
          status: "error",
          error: `Analysis timed out after ${Math.round(timeoutMs / 1000)}s.`,
        };
      }
      if (exitCode !== 0) {
        return {
          status: "error",
          error: stderr.trim() || `Analysis failed with exit code ${exitCode}.`,
        };
      }

      try {
        return { status: "ok", result: JSON.parse(stdout) as EngineResult };
      } catch {
        return { status: "error", error: "Analysis returned invalid JSON." };
      }
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }
  } catch (error) {
    return { status: "error", error: `Could not start analysis: ${describeError(error)}` };
  }
}
