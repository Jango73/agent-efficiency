import { open, readdir, readFile, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { throwIfAborted } from "./cancellation";

/** Directories whose contents never count as surviving code. */
const SKIPPED_DIRS = new Set([
  ".git",
  "node_modules",
  "__pycache__",
  ".venv",
  "venv",
  "dist",
  "build",
  "target",
  ".cache",
]);

export interface RepoIndex {
  byFile: Map<string, Set<string>>;
  global: Set<string>;
}

/** Collapses whitespace the same way the Python engine does. */
export function normalize(line: string): string {
  return line.split(/\s+/).filter((part) => part.length > 0).join(" ");
}

export function isTrivial(norm: string, minLen: number): boolean {
  if ([...norm].length < minLen) return true;
  return !/[\p{L}\p{N}]/u.test(norm);
}

async function listRepoFiles(repo: string, found: string[]): Promise<void> {
  const entries = await readdir(repo, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(repo, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) await listRepoFiles(path, found);
      continue;
    }
    if (entry.isFile()) {
      found.push(path);
      continue;
    }
    if (entry.isSymbolicLink()) {
      const info = await stat(path).catch(() => null);
      if (info?.isFile()) found.push(path);
    }
  }
}

/** UTF-8 text check: no NUL bytes and a valid first block, as the engine needs. */
async function isTextFile(path: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(path, "r");
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const chunk = buffer.subarray(0, bytesRead);
    if (chunk.includes(0)) return false;
    new TextDecoder("utf-8", { fatal: true }).decode(chunk);
    return true;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

function addLines(index: RepoIndex, repo: string, path: string, text: string): void {
  const rel = relative(repo, path);
  let fileSet = index.byFile.get(rel);
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const norm = normalize(raw);
    if (!norm) continue;
    if (!fileSet) {
      fileSet = new Set();
      index.byFile.set(rel, fileSet);
    }
    fileSet.add(norm);
    index.global.add(norm);
  }
}

/** Indexes every normalized text line in the repository for survival checks. */
export async function buildRepoIndex(
  repo: string,
  signal?: AbortSignal,
): Promise<RepoIndex> {
  const index: RepoIndex = { byFile: new Map(), global: new Set() };
  const files: string[] = [];
  await listRepoFiles(repo, files);

  for (const path of files) {
    throwIfAborted(signal);
    if (!(await isTextFile(path))) continue;
    const text = await readFile(path, "utf8").catch(() => null);
    if (text === null) continue;
    addLines(index, repo, path, text);
  }

  return index;
}

/** Returns a repo-relative path when possible, matching the engine's reporting. */
export function relPathForSurvival(path: string, repo: string): string {
  if (!isAbsolute(path)) return path;
  const rel = relative(repo, path);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return rel;
  return path;
}
