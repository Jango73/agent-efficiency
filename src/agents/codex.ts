import { createReadStream, existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { describeError } from "../config";
import type { AgentEntry } from "../types";

export interface CodexScan {
  agent: AgentEntry | null;
  warning: string | null;
}

export async function listJsonlFiles(directory: string, found: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await listJsonlFiles(path, found);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      found.push(path);
    }
  }
}

/**
 * Counts apply_patch tool calls without decoding the whole session JSON:
 * each call lives on a single JSONL line containing both markers.
 */
async function countApplyPatchCalls(file: string): Promise<number> {
  let count = 0;
  const lines = createInterface({
    input: createReadStream(file, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  try {
    for await (const line of lines) {
      if (line.includes('"custom_tool_call"') && line.includes('"name":"apply_patch"')) {
        count += 1;
      }
    }
  } catch {
    // Unreadable session: keep what was counted so far.
  } finally {
    lines.close();
  }
  return count;
}

/** Scans Codex sessions; the engine exposes them as a single `codex` filter. */
export async function scanCodexAgent(directory: string): Promise<CodexScan> {
  if (!existsSync(directory)) {
    return { agent: null, warning: `Codex sessions not found: ${directory}` };
  }

  try {
    const files: string[] = [];
    await listJsonlFiles(directory, files);

    let turns = 0;
    let lastActivity = 0;
    for (const file of files) {
      turns += await countApplyPatchCalls(file);
      const info = await stat(file).catch(() => null);
      if (info) lastActivity = Math.max(lastActivity, info.mtimeMs);
    }

    if (files.length === 0) {
      return { agent: null, warning: `No Codex sessions in ${directory}` };
    }

    return {
      agent: {
        id: "codex",
        kind: "codex",
        source: "codex",
        sessions: files.length,
        turns,
        lastActivity: lastActivity > 0 ? lastActivity : null,
        models: [],
      },
      warning: null,
    };
  } catch (error) {
    return { agent: null, warning: `Could not scan Codex sessions: ${describeError(error)}` };
  }
}
