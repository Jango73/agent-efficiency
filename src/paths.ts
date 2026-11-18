import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

function envPath(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function dataHome(): string {
  return envPath("XDG_DATA_HOME") ?? join(homedir(), ".local", "share");
}

export function appDataDir(): string {
  return join(dataHome(), "agent-efficiency");
}

export function configFile(): string {
  return join(appDataDir(), "config.json");
}

export function resultsDir(): string {
  return join(appDataDir(), "results");
}

export function opencodeDatabase(): string {
  return envPath("OPENCODE_DB") ?? join(homedir(), ".local", "share", "opencode", "opencode.db");
}

export function codexSessionsDir(): string {
  return envPath("CODEX_SESSIONS") ?? join(homedir(), ".codex", "sessions");
}

export function snapshotRoot(): string {
  return envPath("OPENCODE_SNAPSHOT") ?? join(homedir(), ".local", "share", "opencode", "snapshot");
}

export async function ensureAppDirs(): Promise<void> {
  await mkdir(resultsDir(), { recursive: true });
}
