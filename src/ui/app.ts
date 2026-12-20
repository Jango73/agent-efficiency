import {
  BoxRenderable,
  TextRenderable,
  bold,
  createClipboard,
  createCliRenderer,
  createHostClipboard,
  createRendererClipboardAdapter,
  dim,
  fg,
  t,
  type CliRenderer,
  type SelectOption,
} from "@opentui/core";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { basename } from "node:path";
import { scanAgents } from "../agents";
import { runEngine } from "../analysis/engine";
import { formatPercent, formatTimestamp, summarizeRun } from "../analysis/summary";
import { ConfigStore, describeError, type AppConfig } from "../config";
import { ResultStore } from "../storage/results";
import {
  indexEntryFor,
  pairKey,
  type AgentEntry,
  type AnalysisRun,
  type ResultIndexEntry,
} from "../types";
import { FolderBrowser } from "./folder-browser";
import { ListPane } from "./list-pane";
import { ResultsPane } from "./results-pane";
import { StatusBar } from "./status-bar";
import { theme } from "./theme";

interface KeyLike {
  name: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  preventDefault(): void;
}

interface RunProgress {
  index: number;
  total: number;
}

function makeRunId(agent: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const slug = agent.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return `${stamp}-${slug}-${randomUUID().slice(0, 8)}`;
}

/** Top-level application state and key handling. */
export class App {
  private renderer!: CliRenderer;
  private config!: ConfigStore;
  private clipboard: ReturnType<typeof createClipboard> | null = null;
  private readonly store = new ResultStore();

  private codebases!: ListPane;
  private agentsPane!: ListPane;
  private results!: ResultsPane;
  private status!: StatusBar;
  private browser!: FolderBrowser;
  private mainRow!: BoxRenderable;
  private focusables: Array<{ focus(): void }> = [];
  private focusIndex = 0;

  private agents: AgentEntry[] = [];
  private latest = new Map<string, ResultIndexEntry>();
  private displayRun: AnalysisRun | null = null;

  private busy = false;
  private quitting = false;
  private abort: AbortController | null = null;
  private runningPair: string | null = null;
  private runProgress: RunProgress | null = null;
  private selectionToken = 0;

  async start(): Promise<void> {
    this.renderer = await createCliRenderer({
      exitOnCtrlC: false,
      backgroundColor: theme.background,
    });
    this.clipboard = createClipboard({
      host: createHostClipboard(),
      terminal: createRendererClipboardAdapter(this.renderer),
    });

    const loading = this.showLoadingScreen("Loading config...");
    this.config = await ConfigStore.load();

    loading.update("Loading results index...");
    await this.store.init();
    this.latest = await this.store.loadIndex();

    loading.update("Building UI...");
    this.buildUi();
    this.renderer.keyInput.on("keypress", (key: unknown) => this.handleKey(key as KeyLike));

    this.refreshCodebases();
    this.refreshAgents();
    this.applySelection();
    this.focusAt(0);

    loading.hide();
    this.status.setMessage("Ready. Scanning OpenCode and Codex agents…");
    if (this.config.warning) this.status.setMessage(this.config.warning, "error");

    void this.scan(false);
  }

  private showLoadingScreen(message: string): { update(message: string): void; hide(): void } {
    const box = new BoxRenderable(this.renderer, {
      width: "100%",
      height: "100%",
      paddingLeft: 1,
      paddingTop: 1,
      backgroundColor: theme.background,
    });
    const text = new TextRenderable(this.renderer, {
      content: t`${dim(message)}`,
      fg: theme.text,
    });
    box.add(text);
    this.renderer.root.add(box);
    return {
      update: (next) => {
        text.content = t`${dim(next)}`;
      },
      hide: () => {
        box.visible = false;
      },
    };
  }

  private buildUi(): void {
    const renderer = this.renderer;

    const app = new BoxRenderable(renderer, {
      width: "100%",
      height: "100%",
      flexDirection: "column",
      backgroundColor: theme.background,
    });
    renderer.root.add(app);

    const header = new BoxRenderable(renderer, {
      height: 2,
      flexShrink: 0,
      flexDirection: "column",
      paddingLeft: 1,
      backgroundColor: theme.background,
    });
    header.add(
      new TextRenderable(renderer, {
        content: t`${bold(fg(theme.accent)("Agent Efficiency"))}  ${dim("share of agent-written lines that survive")}`,
        fg: theme.text,
      }),
    );
    app.add(header);

    this.mainRow = new BoxRenderable(renderer, {
      flexGrow: 1,
      flexBasis: 0,
      minHeight: 0,
      flexDirection: "row",
      columnGap: 1,
      paddingLeft: 1,
      paddingRight: 1,
      backgroundColor: theme.background,
    });
    app.add(this.mainRow);

    const leftColumn = new BoxRenderable(renderer, {
      width: "42%",
      minWidth: 34,
      flexShrink: 0,
      flexDirection: "column",
      rowGap: 1,
      backgroundColor: theme.background,
    });
    this.mainRow.add(leftColumn);

    this.codebases = new ListPane(renderer, {
      title: " Codebases ",
      emptyText: "(no codebase — press a to add one)",
      onSelectionChange: () => this.applySelection(),
    });
    this.agentsPane = new ListPane(renderer, {
      title: " Agents ",
      emptyText: "(scanning agents — press s to rescan)",
      onSelectionChange: () => this.applySelection(),
    });
    leftColumn.add(this.codebases.root);
    leftColumn.add(this.agentsPane.root);

    this.results = new ResultsPane(renderer);
    this.mainRow.add(this.results.root);

    this.status = new StatusBar(renderer);
    app.add(this.status.root);

    this.browser = new FolderBrowser(renderer, {
      onSelect: (path) => this.addCodebase(path),
      onCancel: () => this.closeDialog(),
    });
    app.add(this.browser.root);

    this.focusables = [this.codebases.select, this.agentsPane.select, this.results.scroll];
  }

  private refreshCodebases(): void {
    const config = this.config.snapshot;
    const options: SelectOption[] = config.codebases.map((repo) => ({
      name: basename(repo) || repo,
      description: this.describeCodebase(repo),
      value: repo,
    }));
    this.codebases.setOptions(options, config.selectedCodebase);
    this.codebases.setTitle(` Codebases (${config.codebases.length}) `);
  }

  private refreshAgents(): void {
    const options: SelectOption[] = this.agents.map((agent) => ({
      name: agent.id,
      description: this.describeAgent(agent),
      value: agent.id,
    }));
    this.agentsPane.setOptions(options, this.config.snapshot.selectedAgent);
    this.agentsPane.setTitle(` Agents (${this.agents.length}) `);

    const selected = this.agentsPane.selectedValue;
    if (selected && selected !== this.config.snapshot.selectedAgent) {
      this.config.update({ selectedAgent: selected });
    }
  }

  private describeCodebase(repo: string): string {
    const latest = this.latestForRepo(repo);
    if (!latest) return `${repo} · no run yet`;
    if (latest.status !== "ok") return `${repo} · ${latest.status}`;
    if ((latest.linesCounted ?? 0) === 0) return `${repo} · no counted lines`;
    return `${repo} · ${formatPercent(latest.ratio ?? 0, latest.linesCounted)} useful`;
  }

  private describeAgent(agent: AgentEntry): string {
    const kind = agent.kind === "mode" ? "mode" : agent.kind === "model" ? "model" : "codex";
    return `${kind} · ${agent.sessions} sessions · ${agent.turns} turns`;
  }

  private latestForRepo(repo: string): ResultIndexEntry | null {
    let latest: ResultIndexEntry | null = null;
    for (const entry of this.latest.values()) {
      if (entry.repo !== repo) continue;
      if (!latest || entry.finishedAt > latest.finishedAt) latest = entry;
    }
    return latest;
  }

  private applySelection(): void {
    const config = this.config.snapshot;
    const repo = this.codebases.selectedValue;
    const agent = this.agentsPane.selectedValue;

    const patch: Partial<AppConfig> = {};
    if (repo && repo !== config.selectedCodebase) patch.selectedCodebase = repo;
    if (agent && agent !== config.selectedAgent) patch.selectedAgent = agent;
    if (Object.keys(patch).length > 0) this.config.update(patch);

    void this.showSelection();
  }

  private async showSelection(): Promise<void> {
    if (this.quitting) return;
    const repo = this.codebases.selectedValue;
    const agentId = this.agentsPane.selectedValue;
    const token = ++this.selectionToken;

    if (!repo) {
      this.displayRun = null;
      this.results.showPlaceholder("Add a codebase with a, then run an analysis with r.");
      return;
    }
    if (!agentId) {
      this.displayRun = null;
      this.results.showPlaceholder(
        "No agents discovered yet. Press s to rescan OpenCode and Codex sessions.",
      );
      return;
    }
    if (this.runningPair === pairKey(repo, agentId)) {
      const progress = this.runProgress ?? { index: 0, total: 1 };
      this.results.showRunning(repo, agentId, progress.index, progress.total);
      return;
    }

    const indexEntry = this.latest.get(pairKey(repo, agentId));
    if (!indexEntry) {
      this.displayRun = null;
      this.results.showIdle(repo, agentId);
      return;
    }

    const run = await this.store.load(indexEntry.id);
    if (token !== this.selectionToken || this.quitting) return;
    if (!run) {
      this.displayRun = null;
      this.results.showIdle(repo, agentId);
      return;
    }
    this.displayRun = run;
    this.results.show(run);
  }

  private async runSelected(): Promise<void> {
    if (!this.ensureIdle()) return;
    const repo = this.codebases.selectedValue;
    const agentId = this.agentsPane.selectedValue;
    if (!repo) {
      this.status.setMessage("Add a codebase first (a).", "warning");
      return;
    }
    if (!agentId) {
      this.status.setMessage("No agent selected. Press s to rescan.", "warning");
      return;
    }
    await this.runQueue([repo], agentId);
  }

  private async runAll(): Promise<void> {
    if (!this.ensureIdle()) return;
    const agentId = this.agentsPane.selectedValue;
    const repos = this.config.snapshot.codebases;
    if (repos.length === 0) {
      this.status.setMessage("Add at least one codebase first (a).", "warning");
      return;
    }
    if (!agentId) {
      this.status.setMessage("No agent selected. Press s to rescan.", "warning");
      return;
    }
    await this.runQueue(repos, agentId);
  }

  private async runQueue(repos: string[], agentId: string): Promise<void> {
    const total = repos.length;
    this.busy = true;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    let completed = 0;
    let failed = 0;
    let cancelled = false;

    try {
      for (let index = 0; index < total; index += 1) {
        const repo = repos[index];
        if (!repo || signal.aborted) {
          cancelled = signal.aborted;
          break;
        }

        this.runningPair = pairKey(repo, agentId);
        this.runProgress = { index, total };
        this.status.startTask(
          `Analyzing ${agentId} on ${basename(repo)} (${index + 1}/${total})`,
          { showElapsed: true },
        );
        this.results.showRunning(repo, agentId, index, total);

        const run = await this.executeRun(repo, agentId, signal);
        if (this.quitting) return;

        completed += 1;
        if (run.status === "error") failed += 1;

        this.latest.set(pairKey(repo, agentId), indexEntryFor(run));
        this.displayRun = run;
        this.runningPair = null;
        this.runProgress = null;
        this.results.show(run);
        this.refreshCodebases();

        if (run.status === "cancelled") {
          cancelled = true;
          break;
        }
      }

      if (cancelled) {
        this.status.setMessage(`Analysis cancelled (${completed}/${total}).`, "warning");
      } else if (failed > 0) {
        this.status.setMessage(`Finished ${completed}/${total} runs — ${failed} failed.`, "warning");
      } else {
        this.status.setMessage(
          total > 1 ? `Finished ${completed} runs.` : "Analysis complete.",
          "success",
        );
      }
    } finally {
      if (!this.quitting) {
        this.status.stopTask();
        this.runningPair = null;
        this.runProgress = null;
        this.busy = false;
        this.abort = null;
        await this.showSelection();
      }
    }
  }

  private async executeRun(
    repo: string,
    agentId: string,
    signal: AbortSignal,
  ): Promise<AnalysisRun> {
    const startedAt = new Date().toISOString();
    const started = performance.now();
    const outcome = await runEngine({ repo, agent: agentId, signal });
    const finishedAt = new Date().toISOString();

    const run: AnalysisRun = {
      id: makeRunId(agentId),
      repo,
      agent: agentId,
      agentLabel: agentId,
      startedAt,
      finishedAt,
      durationMs: Math.round(performance.now() - started),
      status: outcome.status,
      result: outcome.status === "ok" ? outcome.result : null,
      error: outcome.status === "ok" ? null : outcome.error,
    };

    await this.store.save(run);
    return run;
  }

  private async scan(manual: boolean): Promise<void> {
    if (this.busy) {
      if (manual) {
        this.status.setMessage("Busy — wait for the current operation to finish.", "warning");
      }
      return;
    }

    this.busy = true;
    this.status.startTask("Scanning OpenCode and Codex sessions…");
    try {
      const scan = await scanAgents();
      if (this.quitting) return;

      this.agents = scan.agents;
      this.refreshAgents();
      this.applySelection();

      const warning = scan.warnings.length > 0 ? ` ${scan.warnings[0]}` : "";
      if (scan.warnings.length > 0) {
        this.status.setMessage(`Scanned ${scan.agents.length} agents.${warning}`, "warning");
      } else {
        this.status.setMessage(
          `Scanned ${scan.agents.length} agents across OpenCode and Codex.`,
          "success",
        );
      }
    } catch (error) {
      if (!this.quitting) {
        this.status.setMessage(`Agent scan failed: ${describeError(error)}`, "error");
      }
    } finally {
      if (!this.quitting) {
        this.busy = false;
        this.status.stopTask();
      }
    }
  }

  private openDialog(): void {
    if (!this.ensureIdle()) return;
    this.mainRow.visible = false;
    this.status.root.visible = false;
    void this.browser.open(this.codebases.selectedValue ?? homedir());
  }

  private closeDialog(): void {
    this.browser.close();
    this.mainRow.visible = true;
    this.status.root.visible = true;
    this.focusAt(this.focusIndex);
  }

  private addCodebase(path: string): void {
    const config = this.config.snapshot;
    const alreadyListed = config.codebases.includes(path);
    if (!alreadyListed) {
      this.config.update({
        codebases: [...config.codebases, path],
        selectedCodebase: path,
      });
    } else {
      this.config.update({ selectedCodebase: path });
    }

    this.closeDialog();
    this.refreshCodebases();
    this.applySelection();
    this.status.setMessage(
      alreadyListed ? `Codebase already listed: ${path}` : `Added ${path}`,
      alreadyListed ? "warning" : "success",
    );
  }

  private async removeCodebase(): Promise<void> {
    if (!this.ensureIdle()) return;
    const repo = this.codebases.selectedValue;
    if (!repo) {
      this.status.setMessage("No codebase selected.", "warning");
      return;
    }

    const config = this.config.snapshot;
    const removedAt = config.codebases.indexOf(repo);
    const codebases = config.codebases.filter((entry) => entry !== repo);
    const next = codebases[Math.min(removedAt, codebases.length - 1)] ?? null;
    this.config.update({ codebases, selectedCodebase: next });

    this.refreshCodebases();
    this.applySelection();
    this.status.setMessage(`Removed ${repo}`, "success");
  }

  private async copyResults(): Promise<void> {
    if (!this.displayRun) {
      this.status.setMessage("Nothing to copy: run an analysis first.", "warning");
      return;
    }
    if (!this.clipboard) {
      this.status.setMessage("Clipboard is not available.", "warning");
      return;
    }

    try {
      const result = await this.clipboard.writeText(summarizeRun(this.displayRun), {
        destination: "best-available",
      });
      const delivered =
        result.host.status === "written" || result.terminal.status === "attempted";
      this.status.setMessage(
        delivered ? "Summary copied to the clipboard." : "Clipboard unavailable in this terminal.",
        delivered ? "success" : "warning",
      );
    } catch (error) {
      this.status.setMessage(`Clipboard error: ${describeError(error)}`, "error");
    }
  }

  private ensureIdle(): boolean {
    if (!this.busy) return true;
    this.status.setMessage("Busy — wait for the current operation to finish.", "warning");
    return false;
  }

  private focusAt(index: number): void {
    if (this.focusables.length === 0) return;
    const length = this.focusables.length;
    this.focusIndex = ((index % length) + length) % length;
    this.focusables[this.focusIndex]?.focus();
  }

  private handleKey(key: KeyLike): void {
    if (key.ctrl && key.name === "c") {
      key.preventDefault();
      void this.quit();
      return;
    }

    if (this.browser.visible) {
      this.browser.handleKey(key);
      return;
    }

    if (key.name === "q" && !key.ctrl && !key.meta) {
      key.preventDefault();
      void this.quit();
      return;
    }
    if (key.name === "tab" && !key.ctrl && !key.meta) {
      key.preventDefault();
      this.focusAt(this.focusIndex + (key.shift ? -1 : 1));
      return;
    }
    if (key.ctrl || key.meta) return;

    switch (key.name) {
      case "a":
        key.preventDefault();
        this.openDialog();
        break;
      case "x":
        key.preventDefault();
        void this.removeCodebase();
        break;
      case "r":
        key.preventDefault();
        if (key.shift) void this.runAll();
        else void this.runSelected();
        break;
      case "c":
        key.preventDefault();
        void this.copyResults();
        break;
      case "s":
        key.preventDefault();
        void this.scan(true);
        break;
      default:
        break;
    }
  }

  private async quit(): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    this.abort?.abort();
    this.status.stopTask();

    try {
      await this.config.flush();
    } catch {
      // The process is leaving; nothing useful to do with a config error.
    }
    try {
      await this.clipboard?.dispose();
    } catch {
      // Ignore clipboard shutdown failures.
    }

    try {
      this.renderer.destroy();
      await this.renderer.closed;
    } catch {
      // Ignore renderer shutdown failures.
    }
    process.exit(0);
  }
}
