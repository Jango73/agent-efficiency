import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { describeError } from "../config";
import type { AgentEntry } from "../types";

interface Bucket {
  sessions: Set<string>;
  turns: number;
  last: number;
  models: Map<string, number>;
}

/** One assistant message, reduced to the fields the agent list needs. */
interface AssistantRow {
  session_id: string;
  agent: string | null;
  provider: string | null;
  model: string | null;
  created: number | null;
}

/**
 * SQLite extracts the fields instead of handing whole JSON documents to
 * JavaScript: the database holds far more messages than this list needs.
 */
const ASSISTANT_QUERY = `
  SELECT
    session_id,
    json_extract(data, '$.agent') AS agent,
    json_extract(data, '$.model.providerID') AS provider,
    json_extract(data, '$.model.id') AS model,
    json_extract(data, '$.time.created') AS created
  FROM session_message
  WHERE type = 'assistant'
`;

export interface OpencodeScan {
  agents: AgentEntry[];
  warning: string | null;
}

function bucketFor(map: Map<string, Bucket>, key: string): Bucket {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { sessions: new Set(), turns: 0, last: 0, models: new Map() };
    map.set(key, bucket);
  }
  return bucket;
}

function bump(
  map: Map<string, Bucket>,
  key: string,
  sessionId: string,
  createdAt: number,
  modelKey: string | null,
): void {
  const bucket = bucketFor(map, key);
  bucket.sessions.add(sessionId);
  bucket.turns += 1;
  bucket.last = Math.max(bucket.last, createdAt);
  if (modelKey) {
    bucket.models.set(modelKey, (bucket.models.get(modelKey) ?? 0) + 1);
  }
}

function topModels(models: Map<string, number>): string[] {
  return [...models.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([model]) => model);
}

function toEntry(
  id: string,
  kind: "mode" | "model",
  bucket: Bucket,
): AgentEntry {
  return {
    id,
    kind,
    source: "opencode",
    sessions: bucket.sessions.size,
    turns: bucket.turns,
    lastActivity: bucket.last > 0 ? bucket.last : null,
    models: kind === "mode" ? topModels(bucket.models) : [],
  };
}

/**
 * Reads the OpenCode database in read-only mode and aggregates assistant
 * turns by agent mode and by model. The engine accepts both as `--agent`.
 */
export function scanOpencodeAgents(databasePath: string): OpencodeScan {
  if (!existsSync(databasePath)) {
    return { agents: [], warning: `OpenCode database not found: ${databasePath}` };
  }

  let database: Database | null = null;
  try {
    database = new Database(databasePath, { readonly: true });
    const rows = database.query(ASSISTANT_QUERY).all() as AssistantRow[];

    const modes = new Map<string, Bucket>();
    const models = new Map<string, Bucket>();

    for (const row of rows) {
      const modelKey = row.provider && row.model ? `${row.provider}/${row.model}` : null;
      const createdAt = typeof row.created === "number" ? row.created : 0;
      const agent = typeof row.agent === "string" ? row.agent.trim() : "";
      if (agent) bump(modes, agent, row.session_id, createdAt, modelKey);
      if (modelKey) bump(models, modelKey, row.session_id, createdAt, null);
    }

    const agents = [
      ...[...modes.entries()].map(([id, bucket]) => toEntry(id, "mode", bucket)),
      ...[...models.entries()].map(([id, bucket]) => toEntry(id, "model", bucket)),
    ];
    return { agents, warning: null };
  } catch (error) {
    return {
      agents: [],
      warning: `Could not scan OpenCode database: ${describeError(error)}`,
    };
  } finally {
    database?.close();
  }
}
