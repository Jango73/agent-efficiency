import {
  BoxRenderable,
  RenderableEvents,
  ScrollBoxRenderable,
  StyledText,
  TextRenderable,
  bold,
  dim,
  fg,
  t,
  type CliRenderer,
} from "@opentui/core";
import { basename } from "node:path";
import { buildSummary, type SummaryView } from "../analysis/summary";
import type { AnalysisRun } from "../types";
import { ratioColor, theme } from "./theme";

function concat(parts: StyledText[]): StyledText {
  return new StyledText(parts.flatMap((part) => part.chunks));
}

/** Dedicated results pane: a readable, scrollable report for one run. */
export class ResultsPane {
  readonly root: BoxRenderable;
  readonly scroll: ScrollBoxRenderable;
  private readonly text: TextRenderable;

  constructor(renderer: CliRenderer) {
    this.root = new BoxRenderable(renderer, {
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 0,
      minHeight: 0,
      flexDirection: "column",
      border: true,
      title: " Results ",
      borderColor: theme.border,
      backgroundColor: theme.panel,
    });

    this.scroll = new ScrollBoxRenderable(renderer, {
      flexGrow: 1,
      minHeight: 0,
      backgroundColor: theme.panel,
      focusable: true,
      scrollY: true,
      scrollX: false,
      viewportCulling: true,
    });
    this.text = new TextRenderable(renderer, {
      content: "",
      fg: theme.text,
      wrapMode: "word",
      selectable: false,
    });
    this.scroll.add(this.text);
    this.root.add(this.scroll);

    this.scroll.on(RenderableEvents.FOCUSED, () => this.setFocused(true));
    this.scroll.on(RenderableEvents.BLURRED, () => this.setFocused(false));
  }

  show(run: AnalysisRun): void {
    const view = buildSummary(run);
    this.root.title = ` Results — ${run.agentLabel} @ ${basename(run.repo) || run.repo} `;
    this.text.content = this.renderView(view);
    this.toTop();
  }

  showRunning(repo: string, agentLabel: string, index: number, total: number): void {
    const scope = total > 1 ? ` (${index + 1}/${total})` : "";
    this.root.title = ` Results — ${agentLabel} @ ${basename(repo) || repo} `;
    this.text.content = t`${bold(fg(theme.accent)("Analysis in progress…"))}

Agent     ${agentLabel}
Codebase  ${repo}${scope}

${dim("The engine is diffing session snapshots against the repository. This view updates when the run completes.")}`;
    this.toTop();
  }

  showIdle(repo: string, agentLabel: string): void {
    this.root.title = ` Results — ${agentLabel} @ ${basename(repo) || repo} `;
    this.text.content = t`${dim("No analysis stored for this codebase and agent yet.")}

Press ${bold("r")} to analyze this codebase, or ${bold("R")} to run this agent on all codebases sequentially.`;
    this.toTop();
  }

  showPlaceholder(message: string): void {
    this.root.title = " Results ";
    this.text.content = t`${dim(message)}`;
    this.toTop();
  }

  focus(): void {
    this.scroll.focus();
  }

  private renderView(view: SummaryView): StyledText {
    const status =
      view.statusKind === "ok"
        ? fg(theme.success)(view.status)
        : fg(view.statusKind === "cancelled" ? theme.warning : theme.danger)(view.status);

    const metricParts = view.metrics.map((metric) => {
      const value =
        metric.label === "Useful ratio"
          ? fg(ratioColor(view.ratio))(metric.value)
          : metric.value;
      return t`${metric.label.padEnd(20)}${value}\n`;
    });

    const parts = [
      t`${bold(fg(theme.accent)(view.title))}\n${dim(view.subtitle)}\n\n`,
      t`${bold("Status")}   ${status}\n`,
      ...(view.statusDetail ? [t`${dim(view.statusDetail)}\n`] : []),
    ];

    if (metricParts.length > 0) {
      parts.push(t`\n${bold("Metrics")}\n`, concat(metricParts));
    }

    if (view.files.length > 0) {
      parts.push(t`\n\n${bold("Top files")} ${dim("(useful ratio / added lines)")}\n${view.files.join("\n")}`);
    }
    if (view.sessions.length > 0) {
      parts.push(t`\n\n${bold("Top sessions")}\n${view.sessions.join("\n")}`);
    }
    if (view.statusKind === "ok" && !view.hasDetails) {
      parts.push(t`\n\n${dim("No per-file or per-session details in this result.")}`);
    }

    return concat(parts);
  }

  private toTop(): void {
    this.scroll.scrollTo({ x: 0, y: 0 });
  }

  private setFocused(focused: boolean): void {
    this.root.borderColor = focused ? theme.accent : theme.border;
    this.root.backgroundColor = focused ? theme.panelFocus : theme.panel;
    this.scroll.backgroundColor = focused ? theme.panelFocus : theme.panel;
  }
}
