# agent-efficiency

[![Test](https://github.com/Jango73/agent-efficiency/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Jango73/agent-efficiency/actions/workflows/test.yml)

A terminal UI that measures how much of the code written by coding agents survives in a repository.
It scans OpenCode and Codex sessions for the agents that were actually used, lets you pick a codebase and an agent, and runs its built-in TypeScript analysis engine on that pair.
A bias exists in the analysis, as the code is unable to distinguish between refactoring driven by unplanned feature requests and refactoring necessitated by poor agent code.

The engine is read-only: it never modifies the OpenCode database, the Codex
session files, or the analyzed repository.

## Requirements

- [Bun](https://bun.sh) 1.3 or newer
- `git` on `PATH`
- OpenCode sessions at `~/.local/share/opencode/opencode.db`, with snapshots
  at `~/.local/share/opencode/snapshot`
- Codex sessions at `~/.codex/sessions`

## Setup

```sh
./scripts/install.sh
```

The installer is idempotent: it checks each tool and dependency first, installs
only what is missing (Bun via the official installer, `git`/`curl` via the
system package manager), and reuses an existing `node_modules`. It then reports
whether the session sources are available. Rerunning it is safe.

## Run

```sh
./scripts/run.sh
```

The launcher works from any directory and installs dependencies if they are
missing. You can still run `bun start` from the repository root if you prefer.

The agent list is scanned at startup. The first scan reads every OpenCode
assistant message and walks the Codex session files, so it can take a few
seconds; later scans are faster because the files stay in the OS cache.

## Tests

```sh
./scripts/test.sh
```

Runs the automated test suite (Bun's built-in runner). It covers the analysis
engine (patch/diff parsing, filtering, line survival), end-to-end Codex session
analysis, result summaries, and result storage.

## Keys

| Key | Action |
| --- | --- |
| `↑` / `↓` | Move in the focused list |
| `Tab` / `Shift+Tab` | Cycle focus: codebases, agents, results |
| `a` | Add a codebase folder |
| `x` | Remove the selected codebase from the list |
| `r` | Run the selected agent on the selected codebase |
| `R` | Run the selected agent on every listed codebase, one at a time |
| `c` | Copy the current result summary to the clipboard |
| `s` | Rescan OpenCode and Codex agents |
| `q` / `Ctrl+C` | Quit |

`Esc` closes the add-codebase dialog. Adding a folder accepts absolute paths,
relative paths, and `~/…` paths; the resolved absolute path is stored.

Results are labeled with both the agent and the codebase. Selecting another pair
shows its most recent stored run, and running the same pair again replaces what
the UI shows with the new run while keeping the old one on disk.

## Persistence

Everything lives under `$XDG_DATA_HOME/agent-efficiency` (default
`~/.local/share/agent-efficiency`):

- `config.json` — codebase list and the last selected codebase and agent.
  Selection changes are debounced and written atomically.
- `results/index.jsonl` — one line per run with its status, ratio, and counts.
- `results/<run-id>.json` — the full engine result, including per-file and
  per-session details.

Run IDs start with the UTC timestamp and include the agent and a random suffix,
so the directory can be sorted chronologically.

## Configuration

Environment variables:

| Variable | Default |
| --- | --- |
| `OPENCODE_DB` | `~/.local/share/opencode/opencode.db` |
| `OPENCODE_SNAPSHOT` | `~/.local/share/opencode/snapshot` |
| `CODEX_SESSIONS` | `~/.codex/sessions` |
| `XDG_DATA_HOME` | `~/.local/share` |

## How agents are discovered

- OpenCode modes come from the `agent` field of assistant messages.
- OpenCode models come from `model.providerID` / `model.id` and are listed as
  `provider/model`.
- Codex is listed once as `codex` and covers every Codex turn.

## Analysis

The engine runs in-process; no Python or external script is required. It reads
the sessions and reconstructs the lines each matching turn added:

- OpenCode turns are diffed between the snapshot commits recorded on each
  assistant message (`git diff -M -U0 <start> <end>`).
- Codex turns come from the `apply_patch` inputs of the session JSONL files.

A counted line is considered useful when it still exists in the repository,
first in the same file and then anywhere else in the tree. Lines shorter than
8 characters or containing no letter or digit are ignored as trivial and are
not part of the ratio.

Filter matching: a known OpenCode mode (`build`, `explore`, `general`, `plan`)
matches the `agent` field, a value containing `/` matches a provider/model, any
other bare value matches either the mode or the model, and `codex` matches all
Codex turns.

## Layout

```
src/
  agents/      OpenCode (SQLite) and Codex (JSONL) agent scanners
  analysis/    Run orchestration and shared result summaries
  engine/      In-process analysis: snapshots, diffs, apply_patch, survival
  storage/     Run files and index persistence
  ui/          Panes, dialog, status bar, and key handling
  config.ts    Debounced, atomic config store
  paths.ts     Data paths and environment overrides
  types.ts     Shared types and result index helpers
```
