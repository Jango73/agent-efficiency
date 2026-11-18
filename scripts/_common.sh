#!/usr/bin/env bash
# Shared helpers for the scripts in this directory.

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export REPO_ROOT

if [[ -t 1 ]]; then
  COLOR_RESET=$'\033[0m'
  COLOR_BOLD=$'\033[1m'
  COLOR_DIM=$'\033[2m'
  COLOR_INFO=$'\033[36m'
  COLOR_OK=$'\033[32m'
  COLOR_WARN=$'\033[33m'
  COLOR_ERROR=$'\033[31m'
else
  COLOR_RESET=""
  COLOR_BOLD=""
  COLOR_DIM=""
  COLOR_INFO=""
  COLOR_OK=""
  COLOR_WARN=""
  COLOR_ERROR=""
fi

log() {
  printf '%s==>%s %s\n' "$COLOR_INFO" "$COLOR_RESET" "$*"
}

success() {
  printf '%s==>%s %s\n' "$COLOR_OK" "$COLOR_RESET" "$*"
}

warn() {
  printf '%swarning:%s %s\n' "$COLOR_WARN" "$COLOR_RESET" "$*" >&2
}

die() {
  printf '%serror:%s %s\n' "$COLOR_ERROR" "$COLOR_RESET" "$*" >&2
  exit 1
}

# Uses sudo only when the script is not already running as root.
run_as_root() {
  if [[ ${EUID} -eq 0 ]]; then
    "$@"
    return
  fi
  command -v sudo >/dev/null 2>&1 || die "sudo is required to install system packages."
  sudo "$@"
}

package_manager() {
  local candidate
  for candidate in apt-get dnf pacman zypper apk brew; do
    if command -v "$candidate" >/dev/null 2>&1; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

# Prints the package name for a tool on the detected package manager.
package_for() {
  printf '%s' "$2"
}

install_packages() {
  local manager="$1"
  shift
  [[ $# -gt 0 ]] || return 0

  case "$manager" in
    apt-get)
      run_as_root apt-get update -qq
      run_as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
      ;;
    dnf)
      run_as_root dnf install -y "$@"
      ;;
    pacman)
      run_as_root pacman -Sy --needed --noconfirm "$@"
      ;;
    zypper)
      run_as_root zypper --non-interactive install "$@"
      ;;
    apk)
      run_as_root apk add "$@"
      ;;
    brew)
      brew install "$@"
      ;;
    *)
      die "No supported package manager found. Install manually: $*"
      ;;
  esac
}

install_tool() {
  local tool="$1"
  local manager
  manager="$(package_manager)" || die "No supported package manager found. Install $tool manually."
  log "Installing ${tool} with ${manager}…"
  install_packages "$manager" "$(package_for "$manager" "$tool")"
}

# Picks up a Bun installation that exists but is not on the current PATH yet.
ensure_bun_on_path() {
  if ! command -v bun >/dev/null 2>&1 && [[ -x "${HOME}/.bun/bin/bun" ]]; then
    export PATH="${HOME}/.bun/bin:${PATH}"
    hash -r
  fi
}

install_bun() {
  ensure_bun_on_path
  if command -v bun >/dev/null 2>&1; then
    return 0
  fi

  command -v curl >/dev/null 2>&1 || install_tool curl
  log "Installing Bun…"
  curl -fsSL https://bun.sh/install | bash
  ensure_bun_on_path
  command -v bun >/dev/null 2>&1 || die "Bun installation failed."
}

# Installs dependencies when node_modules is missing or the lockfile changed.
ensure_dependencies() {
  local stamp="${REPO_ROOT}/node_modules/.install-stamp"
  if [[ -f "$stamp" ]] && [[ "$stamp" -nt "${REPO_ROOT}/bun.lock" ]]; then
    return 0
  fi
  log "Installing JavaScript dependencies…"
  (cd "$REPO_ROOT" && bun install --frozen-lockfile)
  mkdir -p "${REPO_ROOT}/node_modules"
  touch "$stamp"
}
