/** Raised when the user cancels an analysis mid-flight. */
export class AnalysisAbortedError extends Error {
  constructor() {
    super("Analysis cancelled.");
    this.name = "AnalysisAbortedError";
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AnalysisAbortedError();
}

export function isAbortError(error: unknown): boolean {
  return error instanceof AnalysisAbortedError;
}
