# agent-efficiency

A terminal UI that measures how much of the code written by coding agents survives
in a repository. It scans OpenCode and Codex sessions for the agents that were
actually used, lets you pick a codebase and an agent, and runs the existing
`qualify-agent-efficiency.py` engine on that pair.

The engine is read-only: it never modifies the OpenCode database, the Codex
session files, or the analyzed repository.

## Requirements

- [Bun](https://bun.sh) 1.3 or newer
- Python 3 and `git` on `PATH`
- The analysis engine, by default at
  `~/code/general_scripts/sh/lib/qualify-agent-efficiency.py`
- OpenCode sessions at `~/.local/share/opencode/opencode.db`
- Codex sessions at `~/.codex/sessions`

## Run

```sh
cd ~/code/agent-efficiency
bun install
bun start
```

The agent list is scanned at startup. The first scan reads every OpenCode
assistant message and walks the Codex session files, so it can take a few
seconds; later scans are faster because the files stay in the OS cache.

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
| `CODEX_SESSIONS` | `~/.codex/sessions` |
| `AGENT_EFFICIENCY_ENGINE` | `~/code/general_scripts/sh/lib/qualify-agent-efficiency.py` |
| `AGENT_EFFICIENCY_PYTHON` | `python3` |
| `XDG_DATA_HOME` | `~/.local/share` |

## How agents are discovered

- OpenCode modes come from the `agent` field of assistant messages.
- OpenCode models come from `model.providerID` / `model.id` and are listed as
  `provider/model`.
- Codex is listed once as `codex` and covers every Codex turn.

The Python engine applies the same matching rules: a known OpenCode mode
(`build`, `explore`, `general`, `plan`) matches the `agent` field, a value
containing `/` matches a provider/model, any other bare value matches either the
mode or the model, and `codex` matches all Codex turns.

## Layout

```
src/
  agents/      OpenCode (SQLite) and Codex (JSONL) agent scanners
  analysis/    Python engine invocation and shared result summary
  storage/     Run files and index persistence
  ui/          Panes, dialog, status bar, and key handling
  config.ts    Debounced, atomic config store
  paths.ts     Data paths and environment overrides
  types.ts     Shared types and result index helpers
```
