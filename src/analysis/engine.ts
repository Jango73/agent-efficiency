import { analyzeRepo } from "../engine";
import { describeError } from "../config";
import { isAbortError } from "../engine/cancellation";
import type { EngineResult } from "../types";

export type EngineOutcome =
  | { status: "ok"; result: EngineResult }
  | { status: "error"; error: string }
  | { status: "cancelled"; error: string };

export interface EngineOptions {
  repo: string;
  agent: string;
  signal?: AbortSignal;
}

/**
 * Runs the in-process analysis. The engine lives in `src/engine` and keeps the
 * semantics of the original Python script while sharing the app's runtime.
 */
export async function runEngine(options: EngineOptions): Promise<EngineOutcome> {
  try {
    const result = await analyzeRepo(options);
    return { status: "ok", result };
  } catch (error) {
    if (isAbortError(error) || options.signal?.aborted) {
      return { status: "cancelled", error: "Analysis cancelled." };
    }
    return { status: "error", error: describeError(error) };
  }
}
