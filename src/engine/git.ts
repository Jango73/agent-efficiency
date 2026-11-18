import { AnalysisAbortedError } from "./cancellation";

export interface GitResult {
  code: number;
  stdout: string;
}

/**
 * Runs git with output captured as text. Returns null when git is not
 * installed, mirroring a missing binary rather than a failed command.
 */
export async function runGit(args: string[], signal?: AbortSignal): Promise<GitResult | null> {
  if (!Bun.which("git")) return null;
  if (signal?.aborted) throw new AnalysisAbortedError();

  const child = (() => {
    try {
      return Bun.spawn({
        cmd: ["git", ...args],
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      });
    } catch {
      return null;
    }
  })();
  if (!child) return null;

  const onAbort = (): void => {
    child.kill();
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const [stdout, , code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (signal?.aborted) throw new AnalysisAbortedError();
    return { code, stdout };
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

export type AddedLine = [file: string, line: string];

/** Extracts added lines from `git diff --no-color -U0` output. */
export function parseDiff(output: string): AddedLine[] {
  const added: AddedLine[] = [];
  let currentFile: string | null = null;

  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      let path = line.slice(4).trim();
      if (path.startsWith("b/")) path = path.slice(2);
      currentFile = path === "/dev/null" || path === "dev/null" ? null : path;
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      if (currentFile !== null) added.push([currentFile, line.slice(1)]);
    }
  }

  return added;
}
