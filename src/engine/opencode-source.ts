import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { describeError } from "../config";
import { isAbortError } from "./cancellation";
import { matchesOpencodeTurn } from "./filter";
import { parseDiff, runGit } from "./git";
import { throwIfAborted } from "./cancellation";
import { canonicalPath } from "./fs-utils";
import type { SourceLine } from "./collection";

interface ProjectRow {
  id: string;
  worktree: string | null;
}

interface MessageRow {
  session_id: string;
  data: string;
}

interface AssistantMessage {
  agent?: unknown;
  model?: { providerID?: unknown; id?: unknown } | null;
  snapshot?: { start?: unknown; end?: unknown } | null;
}

export interface OpencodeCollection {
  added: SourceLine[];
  sessionsAnalysed: number;
  sessionsWithTurns: number;
  turnsWithChanges: number;
  projectId: string | null;
  warning: string | null;
}

const EMPTY = (): OpencodeCollection => ({
  added: [],
  sessionsAnalysed: 0,
  sessionsWithTurns: 0,
  turnsWithChanges: 0,
  projectId: null,
  warning: null,
});

/** Finds the OpenCode project whose worktree is the analyzed repository. */
export async function opencodeProjectForRepo(
  database: Database,
  repo: string,
): Promise<string | null> {
  const rows = database.query("SELECT id, worktree FROM project").all() as ProjectRow[];
  const candidates: string[] = [];
  for (const row of rows) {
    if (typeof row.id !== "string" || typeof row.worktree !== "string") continue;
    if ((await canonicalPath(row.worktree)) === repo) candidates.push(row.id);
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0] ?? null;

  let best: string | null = null;
  let bestCount = -1;
  for (const id of candidates) {
    const row = database
      .query("SELECT COUNT(*) AS count FROM session_v2 WHERE project_id = ?")
      .get(id) as { count: number } | null;
    const count = row?.count ?? 0;
    if (count > bestCount) {
      bestCount = count;
      best = id;
    }
  }
  return best;
}

export function opencodeSessionCount(database: Database, projectId: string): number {
  const row = database
    .query("SELECT COUNT(*) AS count FROM session_v2 WHERE project_id = ?")
    .get(projectId) as { count: number } | null;
  return row?.count ?? 0;
}

async function findSnapshotCandidates(root: string): Promise<string[]> {
  const candidates: string[] = [];
  const isSnapshotRepo = async (path: string): Promise<boolean> => {
    const info = await stat(join(path, "HEAD")).catch(() => null);
    return info?.isFile() ?? false;
  };

  if (await isSnapshotRepo(root)) candidates.push(root);

  for (const child of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!child.isDirectory()) continue;
    const childPath = join(root, child.name);
    if (await isSnapshotRepo(childPath)) {
      candidates.push(childPath);
      continue;
    }
    for (const grand of await readdir(childPath, { withFileTypes: true }).catch(() => [])) {
      if (!grand.isDirectory()) continue;
      const grandPath = join(childPath, grand.name);
      if (await isSnapshotRepo(grandPath)) candidates.push(grandPath);
    }
  }

  return candidates;
}

async function resolveSnapshotRepo(
  candidates: string[],
  commit: string,
  signal?: AbortSignal,
): Promise<string | null> {
  for (const candidate of candidates) {
    const result = await runGit(["-C", candidate, "cat-file", "-t", commit], signal);
    if (result?.code === 0 && result.stdout.trim() === "commit") return candidate;
  }
  return candidates[0] ?? null;
}

/** Detects whether the repository has any OpenCode session. */
export async function hasOpencodeSessions(
  databasePath: string,
  repo: string,
): Promise<boolean> {
  if (!existsSync(databasePath)) return false;
  let database: Database | null = null;
  try {
    database = new Database(databasePath, { readonly: true });
    const projectId = await opencodeProjectForRepo(database, repo);
    return projectId !== null && opencodeSessionCount(database, projectId) > 0;
  } catch {
    return false;
  } finally {
    database?.close();
  }
}

/**
 * Collects added lines from matching OpenCode assistant turns by diffing the
 * snapshot commits recorded on each message.
 */
export async function collectOpencode(
  repo: string,
  agentFilter: string,
  databasePath: string,
  snapshotRoot: string,
  signal?: AbortSignal,
): Promise<OpencodeCollection> {
  if (!existsSync(databasePath)) return EMPTY();

  let database: Database | null = null;
  try {
    database = new Database(databasePath, { readonly: true });
    const projectId = await opencodeProjectForRepo(database, repo);
    if (projectId === null) return EMPTY();

    const sessionRows = database
      .query("SELECT id FROM session_v2 WHERE project_id = ?")
      .all(projectId) as Array<{ id: string }>;
    const sessionIds = sessionRows.map((row) => row.id);
    const snapshotCandidates = await findSnapshotCandidates(join(snapshotRoot, projectId));

    const messageRows = database
      .query(
        `SELECT m.session_id AS session_id, m.data AS data
         FROM session_message m
         JOIN session_v2 s ON s.id = m.session_id
         WHERE s.project_id = ? AND m.type = 'assistant'`,
      )
      .all(projectId) as MessageRow[];

    const messagesBySession = new Map<string, string[]>();
    for (const sessionId of sessionIds) messagesBySession.set(sessionId, []);
    for (const row of messageRows) {
      messagesBySession.get(row.session_id)?.push(row.data);
    }

    const added: SourceLine[] = [];
    let sessionsWithTurns = 0;
    let turnsWithChanges = 0;

    for (const sessionId of sessionIds) {
      let hasTurn = false;
      for (const data of messagesBySession.get(sessionId) ?? []) {
        throwIfAborted(signal);

        let message: AssistantMessage;
        try {
          message = JSON.parse(data) as AssistantMessage;
        } catch {
          continue;
        }
        if (!message || typeof message !== "object") continue;

        const agent = typeof message.agent === "string" ? message.agent : null;
        const model = message.model;
        const providerId =
          model && typeof model.providerID === "string" ? model.providerID : null;
        const modelId = model && typeof model.id === "string" ? model.id : null;
        const modelKey = providerId && modelId ? `${providerId}/${modelId}` : null;

        if (!matchesOpencodeTurn(agentFilter, agent, modelKey)) continue;

        const snapshot = message.snapshot;
        const start = snapshot && typeof snapshot.start === "string" ? snapshot.start : null;
        const end = snapshot && typeof snapshot.end === "string" ? snapshot.end : null;
        if (!start || !end || start === end) continue;
        if (snapshotCandidates.length === 0) continue;

        const snapshotRepo = await resolveSnapshotRepo(snapshotCandidates, start, signal);
        if (snapshotRepo === null) continue;

        const diff = await runGit(
          ["-C", snapshotRepo, "diff", "-M", "--no-color", "-U0", start, end],
          signal,
        );
        if (!diff || diff.code !== 0) continue;

        const lines = parseDiff(diff.stdout);
        if (lines.length === 0) continue;

        turnsWithChanges += 1;
        hasTurn = true;
        for (const [file, line] of lines) added.push({ sessionId, file, line });
      }
      if (hasTurn) sessionsWithTurns += 1;
    }

    return {
      added,
      sessionsAnalysed: sessionIds.length,
      sessionsWithTurns,
      turnsWithChanges,
      projectId,
      warning: null,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return { ...EMPTY(), warning: `Could not read OpenCode sessions: ${describeError(error)}` };
  } finally {
    database?.close();
  }
}
