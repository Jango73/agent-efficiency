#!/usr/bin/env bash
# Installs the runtime tools and JavaScript dependencies needed by the app.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
source "${SCRIPT_DIR}/_common.sh"

log "Checking runtime tools…"

command -v git >/dev/null 2>&1 || install_tool git
command -v curl >/dev/null 2>&1 || install_tool curl
install_bun

success "Bun $(bun --version), $(git --version)"

ensure_dependencies
success "JavaScript dependencies are installed."

log "Checking data sources…"
if [[ -f "${OPENCODE_DB:-${HOME}/.local/share/opencode/opencode.db}" ]]; then
  success "OpenCode database found."
else
  warn "OpenCode database not found: ${OPENCODE_DB:-${HOME}/.local/share/opencode/opencode.db}"
fi
if [[ -d "${CODEX_SESSIONS:-${HOME}/.codex/sessions}" ]]; then
  success "Codex sessions found."
else
  warn "Codex sessions not found: ${CODEX_SESSIONS:-${HOME}/.codex/sessions}"
fi
if [[ -d "${OPENCODE_SNAPSHOT:-${HOME}/.local/share/opencode/snapshot}" ]]; then
  success "OpenCode snapshots found."
else
  warn "OpenCode snapshots not found: ${OPENCODE_SNAPSHOT:-${HOME}/.local/share/opencode/snapshot}"
fi

printf '\n'
success "Installation complete. Start the app with: ${REPO_ROOT}/scripts/run.sh"
