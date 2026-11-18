import {
  BoxRenderable,
  TextRenderable,
  dim,
  fg,
  t,
  type CliRenderer,
} from "@opentui/core";
import { theme } from "./theme";

export type StatusKind = "info" | "success" | "warning" | "error";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const KEY_HINTS =
  "↑↓ move · Tab focus · a add · x remove · r run · R run all · c copy · s rescan · q quit";

export interface TaskOptions {
  /** Appends the time since the task started, updated on every tick. */
  showElapsed?: boolean;
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, ms) / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = Math.floor(totalSeconds) % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/** Two-line footer: current activity/message and the key hints. */
export class StatusBar {
  readonly root: BoxRenderable;
  private readonly text: TextRenderable;
  private task: string | null = null;
  private taskStartedAt: number | null = null;
  private message = "";
  private kind: StatusKind = "info";
  private frame = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(renderer: CliRenderer) {
    this.root = new BoxRenderable(renderer, {
      height: 2,
      flexShrink: 0,
      flexDirection: "column",
      paddingLeft: 1,
      paddingRight: 1,
      backgroundColor: theme.background,
    });
    this.text = new TextRenderable(renderer, { content: "", fg: theme.text });
    this.root.add(this.text);
    this.render();
  }

  setMessage(message: string, kind: StatusKind = "info"): void {
    this.message = message;
    this.kind = kind;
    this.render();
  }

  startTask(task: string, options: TaskOptions = {}): void {
    this.task = task;
    this.taskStartedAt = options.showElapsed ? performance.now() : null;
    if (!this.timer) {
      this.timer = setInterval(() => {
        this.frame += 1;
        this.render();
      }, 90);
    }
    this.render();
  }

  updateTask(task: string): void {
    this.task = task;
    this.render();
  }

  stopTask(): void {
    this.task = null;
    this.taskStartedAt = null;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.render();
  }

  private render(): void {
    const active = this.task ?? this.message;
    const color = this.task
      ? theme.accent
      : this.kind === "error"
        ? theme.danger
        : this.kind === "warning"
          ? theme.warning
          : this.kind === "success"
            ? theme.success
            : theme.text;
    const prefix = this.task ? `${SPINNER[this.frame % SPINNER.length] ?? ""} ` : "";
    const elapsed =
      this.task && this.taskStartedAt !== null
        ? ` · ${formatElapsed(performance.now() - this.taskStartedAt)}`
        : "";
    this.text.content = t`${fg(color)(`${prefix}${active || "Ready."}`)}${dim(elapsed)}\n${dim(KEY_HINTS)}`;
  }
}
