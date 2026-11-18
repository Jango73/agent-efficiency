import { createReadStream, existsSync } from "node:fs";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { describeError } from "../config";
import { listJsonlFiles } from "../agents/codex";
import { parseApplyPatch } from "./apply-patch";
import { throwIfAborted, isAbortError } from "./cancellation";
import { canonicalPath } from "./fs-utils";
import { matchesCodexTurn } from "./filter";
import type { SourceLine } from "./collection";

interface SessionMeta {
  id?: unknown;
  cwd?: unknown;
}

export interface CodexCollection {
  added: SourceLine[];
  sessionsAnalysed: number;
  sessionsWithTurns: number;
  turnsWithChanges: number;
  warning: string | null;
}

const EMPTY = (): CodexCollection => ({
  added: [],
  sessionsAnalysed: 0,
  sessionsWithTurns: 0,
  turnsWithChanges: 0,
  warning: null,
});

/** Reads only until the session metadata line; most files have it first. */
async function readSessionMeta(file: string): Promise<SessionMeta | null> {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      let record: unknown;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (!record || typeof record !== "object") continue;
      const entry = record as { type?: unknown; payload?: unknown };
      if (entry.type !== "session_meta") continue;
      const payload = entry.payload;
      return payload && typeof payload === "object" ? (payload as SessionMeta) : {};
    }
  } catch {
    return null;
  } finally {
    lines.close();
    input.destroy();
  }
  return null;
}

async function listSessions(root: string): Promise<string[]> {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  await listJsonlFiles(root, files);
  return files.sort();
}

async function sessionMatchesRepo(meta: SessionMeta, repo: string): Promise<boolean> {
  if (typeof meta.cwd !== "string") return false;
  return (await canonicalPath(meta.cwd)) === repo;
}

async function collectFile(
  file: string,
  repo: string,
  agentFilter: string,
  signal?: AbortSignal,
): Promise<{
  added: SourceLine[];
  hasTurn: boolean;
  sessionId: string;
  turnsWithChanges: number;
  matched: boolean;
}> {
  const meta = await readSessionMeta(file);
  if (!meta || !(await sessionMatchesRepo(meta, repo))) {
    return { added: [], hasTurn: false, sessionId: "", turnsWithChanges: 0, matched: false };
  }

  const sessionId =
    typeof meta.id === "string" && meta.id.length > 0 ? meta.id : basename(file, ".jsonl");
  const added: SourceLine[] = [];
  let hasTurn = false;
  let turnsWithChanges = 0;
  let currentModel: string | null = null;

  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const raw of lines) {
      throwIfAborted(signal);
      const line = raw.trim();
      if (!line) continue;

      let record: unknown;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (!record || typeof record !== "object") continue;
      const entry = record as { type?: unknown; payload?: unknown };

      if (entry.type === "turn_context") {
        const payload = entry.payload as { model?: unknown } | null;
        if (payload && payload.model) currentModel = String(payload.model);
        continue;
      }
      if (entry.type !== "response_item") continue;

      const payload = entry.payload as
        | { type?: unknown; name?: unknown; input?: unknown }
        | null;
      if (!payload) continue;
      if (payload.type !== "custom_tool_call" && payload.type !== "function_call") continue;
      if (payload.name !== "apply_patch") continue;
      if (!matchesCodexTurn(agentFilter, currentModel)) continue;
      if (typeof payload.input !== "string") continue;

      const patchLines = parseApplyPatch(payload.input);
      if (patchLines.length === 0) continue;

      turnsWithChanges += 1;
      hasTurn = true;
      for (const [path, text] of patchLines) added.push({ sessionId, file: path, line: text });
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    // Unreadable session: keep the lines parsed so far.
  } finally {
    lines.close();
    input.destroy();
  }

  return { added, hasTurn, sessionId, turnsWithChanges, matched: true };
}

/** Detects whether any Codex session belongs to the repository. */
export async function hasCodexSessions(root: string, repo: string): Promise<boolean> {
  for (const file of await listSessions(root)) {
    const meta = await readSessionMeta(file);
    if (meta && (await sessionMatchesRepo(meta, repo))) return true;
  }
  return false;
}

/** Collects added lines from Codex `apply_patch` calls for this repository. */
export async function collectCodex(
  repo: string,
  agentFilter: string,
  sessionsRoot: string,
  signal?: AbortSignal,
): Promise<CodexCollection> {
  if (!existsSync(sessionsRoot)) return EMPTY();

  const result = EMPTY();
  try {
    for (const file of await listSessions(sessionsRoot)) {
      throwIfAborted(signal);
      const collected = await collectFile(file, repo, agentFilter, signal);
      if (!collected.matched) continue;

      result.sessionsAnalysed += 1;
      result.turnsWithChanges += collected.turnsWithChanges;
      if (collected.hasTurn) result.sessionsWithTurns += 1;
      result.added.push(...collected.added);
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    return { ...result, warning: `Could not read Codex sessions: ${describeError(error)}` };
  }

  return result;
}
