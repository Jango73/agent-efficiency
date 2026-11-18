import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resultsDir } from "../paths";
import {
  indexEntryFor,
  pairKey,
  type AnalysisRun,
  type ResultIndexEntry,
} from "../types";

/**
 * Persists each run as a timestamped JSON file plus one compact index line.
 * The index keeps startup cheap while the full files retain every detail.
 */
export class ResultStore {
  private readonly directory: string;

  constructor(directory: string = resultsDir()) {
    this.directory = directory;
  }

  private get indexFile(): string {
    return join(this.directory, "index.jsonl");
  }

  private runFile(id: string): string {
    return join(this.directory, `${id}.json`);
  }

  async init(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
  }

  async save(run: AnalysisRun): Promise<void> {
    await this.init();
    await writeFile(this.runFile(run.id), `${JSON.stringify(run, null, 2)}\n`, "utf8");
    await appendFile(this.indexFile, `${JSON.stringify(indexEntryFor(run))}\n`, "utf8");
  }

  async load(id: string): Promise<AnalysisRun | null> {
    try {
      return JSON.parse(await readFile(this.runFile(id), "utf8")) as AnalysisRun;
    } catch {
      return null;
    }
  }

  /** Latest index entry for each (codebase, agent) pair. */
  async loadIndex(): Promise<Map<string, ResultIndexEntry>> {
    const latest = new Map<string, ResultIndexEntry>();
    let content: string;
    try {
      content = await readFile(this.indexFile, "utf8");
    } catch {
      return latest;
    }

    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as ResultIndexEntry;
        if (!entry.id || !entry.repo || !entry.agent) continue;
        latest.set(pairKey(entry.repo, entry.agent), entry);
      } catch {
        // Ignore a truncated or malformed index line.
      }
    }
    return latest;
  }
}
