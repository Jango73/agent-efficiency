import { codexSessionsDir, opencodeDatabase, snapshotRoot } from "../paths";
import { throwIfAborted } from "./cancellation";
import { collectCodex, hasCodexSessions } from "./codex-source";
import { canonicalPath } from "./fs-utils";
import type { SourceLine } from "./collection";
import { collectOpencode, hasOpencodeSessions } from "./opencode-source";
import { buildRepoIndex, isTrivial, normalize, relPathForSurvival } from "./repo-index";
import type { EngineResult, FileStat, SessionStat, SessionSource } from "../types";

export const DEFAULT_MIN_LEN = 8;

export interface AnalyzeOptions {
  repo: string;
  agent: string;
  signal?: AbortSignal;
}

async function detectSources(repo: string): Promise<SessionSource[]> {
  const sources: SessionSource[] = [];
  if (await hasOpencodeSessions(opencodeDatabase(), repo)) sources.push("opencode");
  if (await hasCodexSessions(codexSessionsDir(), repo)) sources.push("codex");
  return sources;
}

function fileStat(target: Record<string, FileStat>, path: string): FileStat {
  let stat = target[path];
  if (!stat) {
    stat = { added: 0, useful: 0, useless: 0 };
    target[path] = stat;
  }
  return stat;
}

function sessionStat(target: Record<string, SessionStat>, id: string): SessionStat {
  let stat = target[id];
  if (!stat) {
    stat = { added: 0, useful: 0, useless: 0, trivial: 0 };
    target[id] = stat;
  }
  return stat;
}

function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) sorted[key] = record[key] as T;
  return sorted;
}

/**
 * Measures how much of the code written by one agent survives in a repository.
 * Read-only: the database, snapshots, sessions and target repo are never touched.
 */
export async function analyzeRepo(options: AnalyzeOptions): Promise<EngineResult> {
  const started = performance.now();
  const signal = options.signal;
  throwIfAborted(signal);

  const repo = await canonicalPath(options.repo);
  const sources = await detectSources(repo);
  if (sources.length === 0) {
    throw new Error(`No sessions found for repo ${repo} in any source.`);
  }

  const collected: SourceLine[] = [];
  let sessionsAnalysed = 0;
  let sessionsWithTurns = 0;
  let turnsWithChanges = 0;
  let projectId: string | null = null;

  for (const source of sources) {
    throwIfAborted(signal);
    if (source === "opencode") {
      const result = await collectOpencode(
        repo,
        options.agent,
        opencodeDatabase(),
        snapshotRoot(),
        signal,
      );
      collected.push(...result.added);
      sessionsAnalysed += result.sessionsAnalysed;
      sessionsWithTurns += result.sessionsWithTurns;
      turnsWithChanges += result.turnsWithChanges;
      if (projectId === null) projectId = result.projectId;
    } else {
      const result = await collectCodex(repo, options.agent, codexSessionsDir(), signal);
      collected.push(...result.added);
      sessionsAnalysed += result.sessionsAnalysed;
      sessionsWithTurns += result.sessionsWithTurns;
      turnsWithChanges += result.turnsWithChanges;
      if (projectId === null) projectId = "codex";
    }
  }

  const index = await buildRepoIndex(repo, signal);

  let useful = 0;
  let useless = 0;
  let trivialIgnored = 0;
  const perFile: Record<string, FileStat> = {};
  const perSession: Record<string, SessionStat> = {};

  for (const { sessionId, file, line } of collected) {
    const norm = normalize(line);
    if (isTrivial(norm, DEFAULT_MIN_LEN)) {
      trivialIgnored += 1;
      sessionStat(perSession, sessionId).trivial += 1;
      continue;
    }

    const path = relPathForSurvival(file, repo);
    fileStat(perFile, path).added += 1;
    sessionStat(perSession, sessionId).added += 1;

    const survived =
      (index.byFile.get(path)?.has(norm) ?? false) || index.global.has(norm);
    if (survived) {
      useful += 1;
      fileStat(perFile, path).useful += 1;
      sessionStat(perSession, sessionId).useful += 1;
    } else {
      useless += 1;
      fileStat(perFile, path).useless += 1;
      sessionStat(perSession, sessionId).useless += 1;
    }
  }

  const linesCounted = useful + useless;
  const elapsed = (performance.now() - started) / 1000;

  return {
    agent: options.agent,
    repo,
    sources,
    project_id: projectId,
    sessions_analysed: sessionsAnalysed,
    sessions_with_agent_turns: sessionsWithTurns,
    turns_with_changes: turnsWithChanges,
    lines_added_total: collected.length,
    lines_counted: linesCounted,
    useful,
    useless,
    trivial_ignored: trivialIgnored,
    ratio_useful: linesCounted > 0 ? useful / linesCounted : 0,
    elapsed_seconds: Math.round(elapsed * 1000) / 1000,
    per_file: sortedRecord(perFile),
    per_session: sortedRecord(perSession),
  };
}
