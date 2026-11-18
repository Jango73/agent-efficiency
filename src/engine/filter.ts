/**
 * Modes known to the original engine. They only match the `agent` field, while
 * a model filter (`provider/model`) only matches the model.
 */
export const KNOWN_MODES = new Set(["build", "explore", "general", "plan"]);

/** Matches an OpenCode assistant turn, following the engine's filter rules. */
export function matchesOpencodeTurn(
  filter: string,
  agent: string | null,
  modelKey: string | null,
): boolean {
  if (KNOWN_MODES.has(filter)) return agent === filter;
  if (filter.includes("/")) return modelKey === filter;
  return agent === filter || modelKey === filter;
}

/** Matches a Codex apply_patch call; Codex has no modes. */
export function matchesCodexTurn(filter: string, model: string | null): boolean {
  if (KNOWN_MODES.has(filter) || filter === "codex") return true;
  if (filter.includes("/")) return model === filter;
  return true;
}
