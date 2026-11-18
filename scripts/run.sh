#!/usr/bin/env bash
# Launches the agent-efficiency TUI from any working directory.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/_common.sh
source "${SCRIPT_DIR}/_common.sh"

ensure_bun_on_path
command -v bun >/dev/null 2>&1 ||
  die "Bun is not installed. Run ${SCRIPT_DIR}/install.sh first."

ensure_dependencies

cd "$REPO_ROOT"
exec bun run src/index.ts "$@"
