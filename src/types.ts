/** Kinds of entries exposed in the agent list. */
export type AgentKind = "mode" | "model" | "codex";

/** Session stores the analysis engine can read. */
export type SessionSource = "opencode" | "codex";

/** One selectable entry of the agent list. */
export interface AgentEntry {
  /** Value passed to the engine's `--agent` filter. */
  id: string;
  kind: AgentKind;
  source: SessionSource;
  sessions: number;
  /** Assistant turns for OpenCode, apply_patch calls for Codex. */
  turns: number;
  /** Epoch milliseconds of the latest known activity, when available. */
  lastActivity: number | null;
  /** Models used with this entry, most used first (modes only). */
  models: string[];
}

export interface AgentScan {
  agents: AgentEntry[];
  scannedAt: string;
  warnings: string[];
}

export interface FileStat {
  added: number;
  useful: number;
  useless: number;
}

export interface SessionStat extends FileStat {
  trivial: number;
}

/** JSON payload produced by qualify-agent-efficiency.py --json --details. */
export interface EngineResult {
  agent: string;
  repo: string;
  sources: string[];
  project_id: string | null;
  sessions_analysed: number;
  sessions_with_agent_turns: number;
  turns_with_changes: number;
  lines_added_total: number;
  lines_counted: number;
  useful: number;
  useless: number;
  trivial_ignored: number;
  ratio_useful: number;
  elapsed_seconds: number;
  per_file?: Record<string, FileStat>;
  per_session?: Record<string, SessionStat>;
}

export type RunStatus = "ok" | "error" | "cancelled";

/** A complete analysis attempt, persisted on disk. */
export interface AnalysisRun {
  id: string;
  repo: string;
  agent: string;
  agentLabel: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  status: RunStatus;
  result: EngineResult | null;
  error: string | null;
}

/** Compact record appended to results/index.jsonl. */
export interface ResultIndexEntry {
  id: string;
  repo: string;
  agent: string;
  agentLabel: string;
  startedAt: string;
  finishedAt: string;
  status: RunStatus;
  ratio: number | null;
  useful: number;
  useless: number;
  linesCounted: number;
}

/** Identity of a (codebase, agent) pair inside maps and the index. */
export function pairKey(repo: string, agent: string): string {
  return `${repo}\u0000${agent}`;
}

export function indexEntryFor(run: AnalysisRun): ResultIndexEntry {
  return {
    id: run.id,
    repo: run.repo,
    agent: run.agent,
    agentLabel: run.agentLabel,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    status: run.status,
    ratio: run.result ? run.result.ratio_useful : null,
    useful: run.result ? run.result.useful : 0,
    useless: run.result ? run.result.useless : 0,
    linesCounted: run.result ? run.result.lines_counted : 0,
  };
}
