import { basename } from "node:path";
import type { AnalysisRun, FileStat, SessionStat } from "../types";

export interface SummaryMetric {
  label: string;
  value: string;
}

export interface SummaryView {
  title: string;
  subtitle: string;
  status: string;
  statusDetail: string | null;
  statusKind: AnalysisRun["status"];
  ratio: number | null;
  metrics: SummaryMetric[];
  files: string[];
  sessions: string[];
  hasDetails: boolean;
}

const MAX_FILES = 15;
const MAX_SESSIONS = 10;

export function formatPercent(ratio: number, total: number): string {
  if (total <= 0) return "n/a";
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function formatFile(path: string, stat: FileStat): string {
  const counted = stat.useful + stat.useless;
  const ratio = formatPercent(counted > 0 ? stat.useful / counted : 0, counted).padStart(6);
  return `  ${ratio} useful  ${String(stat.added).padStart(6)} added  ${path}`;
}

function formatSession(id: string, stat: SessionStat): string {
  const counted = stat.useful + stat.useless;
  const ratio = formatPercent(counted > 0 ? stat.useful / counted : 0, counted).padStart(6);
  const name = id.length > 16 ? `${id.slice(0, 16)}…` : id;
  return `  ${ratio} useful  ${String(stat.added).padStart(6)} added  ${name}`;
}

function topFiles(perFile: Record<string, FileStat> | undefined): string[] {
  if (!perFile) return [];
  return Object.entries(perFile)
    .sort((a, b) => b[1].added - a[1].added || a[0].localeCompare(b[0]))
    .slice(0, MAX_FILES)
    .map(([path, stat]) => formatFile(path, stat));
}

function topSessions(perSession: Record<string, SessionStat> | undefined): string[] {
  if (!perSession) return [];
  return Object.entries(perSession)
    .sort((a, b) => b[1].added - a[1].added || a[0].localeCompare(b[0]))
    .slice(0, MAX_SESSIONS)
    .map(([id, stat]) => formatSession(id, stat));
}

/** Turns a stored run into the structured view shared by the UI and clipboard. */
export function buildSummary(run: AnalysisRun): SummaryView {
  const result = run.result;
  const title = `${run.agentLabel} @ ${basename(run.repo) || run.repo}`;
  const subtitle = `${run.repo} · ${formatTimestamp(run.startedAt)} · ${(run.durationMs / 1000).toFixed(1)}s`;

  if (!result) {
    const cancelled = run.status === "cancelled";
    return {
      title,
      subtitle,
      status: cancelled ? "Cancelled" : "Failed",
      statusDetail:
        run.error ?? (cancelled ? "Analysis cancelled." : "Analysis failed."),
      statusKind: run.status,
      ratio: null,
      metrics: [],
      files: [],
      sessions: [],
      hasDetails: false,
    };
  }

  const counted = result.useful + result.useless;
  const metrics: SummaryMetric[] = [
    { label: "Useful ratio", value: `${formatPercent(result.ratio_useful, counted)} (${result.useful} / ${counted})` },
    { label: "Useful lines", value: String(result.useful) },
    { label: "Useless lines", value: String(result.useless) },
    { label: "Lines added", value: String(result.lines_added_total) },
    { label: "Trivial ignored", value: String(result.trivial_ignored) },
    { label: "Sessions analysed", value: String(result.sessions_analysed) },
    { label: "Sessions with turns", value: String(result.sessions_with_agent_turns) },
    { label: "Turns with changes", value: String(result.turns_with_changes) },
    { label: "Sources", value: result.sources.join(", ") || "none" },
  ];

  return {
    title,
    subtitle,
    status: "Completed",
    statusDetail: null,
    statusKind: run.status,
    ratio: result.ratio_useful,
    metrics,
    files: topFiles(result.per_file),
    sessions: topSessions(result.per_session),
    hasDetails: Boolean(result.per_file || result.per_session),
  };
}

/** Human-readable text copied to the clipboard. */
export function summarizeRun(run: AnalysisRun): string {
  const view = buildSummary(run);
  const lines = [
    `Agent Efficiency — ${view.title}`,
    `Codebase: ${run.repo}`,
    `Agent: ${run.agent}`,
    `Run: ${formatTimestamp(run.startedAt)} (${(run.durationMs / 1000).toFixed(1)}s)`,
    `Status: ${view.status}${view.statusDetail ? ` — ${view.statusDetail}` : ""}`,
    "",
    ...view.metrics.map((metric) => `${metric.label}: ${metric.value}`),
  ];

  if (view.files.length > 0) {
    lines.push("", "Top files (useful / added):", ...view.files);
  }
  if (view.sessions.length > 0) {
    lines.push("", "Top sessions:", ...view.sessions);
  }

  return `${lines.join("\n")}\n`;
}
