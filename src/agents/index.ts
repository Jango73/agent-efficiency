import { codexSessionsDir, opencodeDatabase } from "../paths";
import type { AgentEntry, AgentScan } from "../types";
import { scanCodexAgent } from "./codex";
import { scanOpencodeAgents } from "./opencode";

const KIND_ORDER: Record<AgentEntry["kind"], number> = {
  mode: 0,
  model: 1,
  codex: 2,
};

function sortAgents(agents: AgentEntry[]): AgentEntry[] {
  return agents.sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.turns - a.turns ||
      a.id.localeCompare(b.id),
  );
}

/** Discovers every agent the analysis engine can target. */
export async function scanAgents(): Promise<AgentScan> {
  const warnings: string[] = [];

  const opencode = scanOpencodeAgents(opencodeDatabase());
  if (opencode.warning) warnings.push(opencode.warning);

  const codex = await scanCodexAgent(codexSessionsDir());
  if (codex.warning) warnings.push(codex.warning);

  const agents = sortAgents([
    ...opencode.agents,
    ...(codex.agent ? [codex.agent] : []),
  ]);

  return { agents, scannedAt: new Date().toISOString(), warnings };
}
