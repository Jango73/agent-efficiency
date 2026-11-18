import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  RenderableEvents,
  SelectRenderable,
  SelectRenderableEvents,
  TextRenderable,
  dim,
  t,
  type CliRenderer,
  type SelectOption,
} from "@opentui/core";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { theme } from "./theme";

/** Minimal key shape, so the browser stays independent from the app's types. */
export interface FolderBrowserKey {
  name: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  preventDefault(): void;
}

export interface FolderBrowserOptions {
  /** Called with an absolute directory path when the user confirms. */
  onSelect: (path: string) => void;
  /** Called when the user closes the browser without choosing. */
  onCancel?: () => void;
}

interface DirectoryEntry {
  name: string;
  path: string;
}

const USE_CURRENT = "\u0000use-current";
const PATH_PLACEHOLDER = "Path to a directory…";
const HINTS =
  "↑↓ move · Enter open · Space use · ← up · / path · h hidden · Esc back";

function expandHome(raw: string): string {
  const value = raw.trim().replace(/^['"]|['"]$/g, "");
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return join(homedir(), value.slice(2));
  return value;
}

/** Resolves typed input against the browsed directory when it is relative. */
function resolveFrom(base: string, raw: string): string {
  const value = expandHome(raw);
  return value.startsWith("/") ? value : resolve(base, value);
}

/**
 * Self-contained modal directory browser. It knows nothing about codebases or
 * the rest of the application: callers open it at a path and receive one.
 */
export class FolderBrowser {
  readonly root: BoxRenderable;
  private readonly input: InputRenderable;
  private readonly list: SelectRenderable;
  private readonly errorText: TextRenderable;
  private readonly onSelect: (path: string) => void;
  private readonly onCancel: (() => void) | undefined;

  private currentPath = homedir();
  private showHidden = false;
  private focusMode: "list" | "input" = "list";
  private loadToken = 0;

  constructor(renderer: CliRenderer, options: FolderBrowserOptions) {
    this.onSelect = options.onSelect;
    this.onCancel = options.onCancel;

    this.root = new BoxRenderable(renderer, {
      flexGrow: 1,
      flexBasis: 0,
      minHeight: 0,
      flexDirection: "column",
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: theme.background,
      visible: false,
    });

    const box = new BoxRenderable(renderer, {
      width: "80%",
      minWidth: 50,
      height: "75%",
      minHeight: 14,
      flexShrink: 0,
      flexDirection: "column",
      border: true,
      title: " Add codebase ",
      borderColor: theme.accent,
      backgroundColor: theme.panel,
      padding: 1,
      rowGap: 1,
    });
    this.root.add(box);

    this.input = new InputRenderable(renderer, {
      flexShrink: 0,
      placeholder: PATH_PLACEHOLDER,
      backgroundColor: theme.input,
      textColor: theme.text,
      focusedBackgroundColor: theme.input,
      focusedTextColor: theme.text,
      placeholderColor: theme.muted,
    });
    box.add(this.input);

    this.list = new SelectRenderable(renderer, {
      flexGrow: 1,
      flexBasis: 0,
      minHeight: 0,
      paddingLeft: 1,
      paddingRight: 1,
      options: [],
      showDescription: false,
      showScrollIndicator: true,
      wrapSelection: true,
      backgroundColor: theme.panel,
      focusedBackgroundColor: theme.panel,
      textColor: theme.text,
      focusedTextColor: theme.text,
      selectedBackgroundColor: theme.selection,
      selectedTextColor: theme.text,
      descriptionColor: theme.muted,
      selectedDescriptionColor: theme.muted,
    });
    box.add(this.list);

    this.errorText = new TextRenderable(renderer, {
      content: "",
      fg: theme.danger,
      flexShrink: 0,
      wrapMode: "none",
      truncate: true,
    });
    box.add(this.errorText);

    box.add(
      new TextRenderable(renderer, {
        content: t`${dim(HINTS)}`,
        fg: theme.muted,
        flexShrink: 0,
        wrapMode: "none",
        truncate: true,
      }),
    );

    this.input.on(InputRenderableEvents.ENTER, () => {
      const typed = this.input.value.trim();
      if (!typed) {
        this.focusList();
        return;
      }
      void this.navigate(resolveFrom(this.currentPath, typed), true);
    });
    this.input.on(RenderableEvents.FOCUSED, () => {
      this.focusMode = "input";
    });
    this.list.on(RenderableEvents.FOCUSED, () => {
      this.focusMode = "list";
    });
    this.list.on(SelectRenderableEvents.ITEM_SELECTED, () => {
      if (!this.visible) return;
      const value = this.selectedValue();
      if (value === USE_CURRENT) this.chooseCurrent();
      else if (value !== null) void this.navigate(value, true);
    });
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** Shows the browser and loads `startPath` (defaults to the home directory). */
  async open(startPath?: string): Promise<void> {
    this.root.visible = true;
    this.showHidden = false;
    this.errorText.content = "";
    this.input.value = "";
    const target = startPath?.trim() ? startPath : homedir();
    await this.navigate(target, true);
  }

  close(): void {
    this.loadToken += 1;
    this.root.visible = false;
    this.errorText.content = "";
  }

  /** Handles navigation keys; printable keys still reach the path input. */
  handleKey(key: FolderBrowserKey): void {
    if (!this.visible) return;

    if (key.name === "escape") {
      key.preventDefault();
      if (this.focusMode === "input") this.focusList();
      else this.cancel();
      return;
    }
    if (key.name === "tab") {
      key.preventDefault();
      if (this.focusMode === "input") this.focusList();
      else this.focusPath(true);
      return;
    }
    if (this.focusMode === "input") return;

    if ((key.ctrl && key.name === "l") || key.name === "/") {
      key.preventDefault();
      this.focusPath(true);
      return;
    }
    if (key.name === "left" || key.name === "backspace") {
      key.preventDefault();
      void this.goUp();
      return;
    }
    if (key.name === "space" || key.name === " ") {
      key.preventDefault();
      this.chooseCurrent();
      return;
    }
    if (key.name === "h" && !key.ctrl && !key.meta) {
      key.preventDefault();
      this.showHidden = !this.showHidden;
      void this.navigate(this.currentPath, false);
    }
  }

  private selectedValue(): string | null {
    const value = this.list.getSelectedOption()?.value;
    return typeof value === "string" ? value : null;
  }

  private async navigate(rawPath: string, focusList: boolean): Promise<void> {
    const token = ++this.loadToken;
    const target = resolveFrom(this.currentPath, rawPath);
    const info = await stat(target).catch(() => null);
    if (!info) {
      this.fail(`Not found: ${target}`, target);
      return;
    }
    if (!info.isDirectory()) {
      this.fail(`Not a directory: ${target}`, target);
      return;
    }

    const entries = await this.readDirectories(target);
    if (entries === null) return;
    if (token !== this.loadToken) return;

    this.currentPath = target;
    this.errorText.content = "";
    this.input.value = target;
    this.setOptions(entries);
    if (focusList) this.focusList();
  }

  private async readDirectories(path: string): Promise<DirectoryEntry[] | null> {
    let names;
    try {
      names = await readdir(path, { withFileTypes: true });
    } catch {
      this.fail(`Cannot read directory: ${path}`, path);
      return null;
    }

    const entries: DirectoryEntry[] = [];
    for (const entry of names) {
      if (!this.showHidden && entry.name.startsWith(".")) continue;
      const child = join(path, entry.name);
      if (entry.isDirectory()) {
        entries.push({ name: entry.name, path: child });
        continue;
      }
      if (entry.isSymbolicLink()) {
        const info = await stat(child).catch(() => null);
        if (info?.isDirectory()) entries.push({ name: entry.name, path: child });
      }
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));
    return entries;
  }

  private setOptions(entries: DirectoryEntry[]): void {
    const options: SelectOption[] = [
      {
        name: "✓ Use this folder",
        description: "",
        value: USE_CURRENT,
      },
    ];

    const parent = dirname(this.currentPath);
    if (parent !== this.currentPath) {
      options.push({ name: "..", description: "", value: parent });
    }

    for (const entry of entries) {
      options.push({ name: `${entry.name}/`, description: "", value: entry.path });
    }

    this.list.options = options;
    this.list.setSelectedIndex(0);
  }

  private async goUp(): Promise<void> {
    const parent = dirname(this.currentPath);
    if (parent === this.currentPath) return;
    await this.navigate(parent, true);
  }

  private chooseCurrent(): void {
    const path = this.currentPath;
    this.close();
    this.onSelect(path);
  }

  private cancel(): void {
    this.close();
    this.onCancel?.();
  }

  private fail(message: string, attempted: string): void {
    this.errorText.content = message;
    this.input.value = attempted;
    this.focusPath(false);
  }

  private focusList(): void {
    this.focusMode = "list";
    this.input.value = this.currentPath;
    this.input.placeholder = PATH_PLACEHOLDER;
    this.errorText.content = "";
    this.list.focus();
  }

  private focusPath(clear: boolean): void {
    this.focusMode = "input";
    if (clear) {
      this.input.value = "";
      this.input.placeholder = this.currentPath;
    }
    this.input.focus();
  }
}
