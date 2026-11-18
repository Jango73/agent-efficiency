import { readFile, rename, writeFile } from "node:fs/promises";
import { configFile, ensureAppDirs } from "./paths";

/** User choices persisted between runs. */
export interface AppConfig {
  codebases: string[];
  selectedCodebase: string | null;
  selectedAgent: string | null;
}

function emptyConfig(): AppConfig {
  return { codebases: [], selectedCodebase: null, selectedAgent: null };
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function sanitize(value: unknown): AppConfig {
  const config = emptyConfig();
  if (!value || typeof value !== "object") return config;

  const record = value as Record<string, unknown>;
  if (Array.isArray(record.codebases)) {
    const seen = new Set<string>();
    for (const entry of record.codebases) {
      if (!isString(entry) || seen.has(entry)) continue;
      seen.add(entry);
      config.codebases.push(entry);
    }
  }
  if (isString(record.selectedCodebase) && config.codebases.includes(record.selectedCodebase)) {
    config.selectedCodebase = record.selectedCodebase;
  } else if (config.codebases.length > 0) {
    config.selectedCodebase = config.codebases[0] ?? null;
  }
  if (isString(record.selectedAgent)) {
    config.selectedAgent = record.selectedAgent;
  }
  return config;
}

/**
 * Small JSON store for user choices. Saves are debounced and serialized so
 * rapid selection changes never interleave writes.
 */
export class ConfigStore {
  readonly warning: string | null;
  private data: AppConfig;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  private constructor(data: AppConfig, warning: string | null) {
    this.data = data;
    this.warning = warning;
  }

  static async load(): Promise<ConfigStore> {
    try {
      const raw = await readFile(configFile(), "utf8");
      return new ConfigStore(sanitize(JSON.parse(raw)), null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return new ConfigStore(emptyConfig(), null);
      }
      return new ConfigStore(emptyConfig(), `Could not read ${configFile()}: ${describeError(error)}`);
    }
  }

  get snapshot(): AppConfig {
    return {
      codebases: [...this.data.codebases],
      selectedCodebase: this.data.selectedCodebase,
      selectedAgent: this.data.selectedAgent,
    };
  }

  update(patch: Partial<AppConfig>): void {
    Object.assign(this.data, patch);
    this.scheduleSave();
  }

  /** Writes any pending change immediately; call before shutting down. */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.persist();
  }

  private scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.persist();
    }, 250);
  }

  private persist(): Promise<void> {
    const payload = `${JSON.stringify(this.data, null, 2)}\n`;
    this.writeChain = this.writeChain
      .then(async () => {
        await ensureAppDirs();
        const temporary = `${configFile()}.tmp`;
        await writeFile(temporary, payload, "utf8");
        await rename(temporary, configFile());
      })
      .catch((error: unknown) => {
        console.error(`Could not persist config: ${describeError(error)}`);
      });
    return this.writeChain;
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
