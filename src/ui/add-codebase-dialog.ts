import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  TextRenderable,
  bold,
  dim,
  fg,
  t,
  type CliRenderer,
} from "@opentui/core";
import { theme } from "./theme";

export interface AddCodebaseDialogOptions {
  onConfirm: (value: string) => void;
}

/** Centered modal asking for a codebase directory. */
export class AddCodebaseDialog {
  readonly root: BoxRenderable;
  private readonly input: InputRenderable;
  private readonly errorText: TextRenderable;
  private readonly onConfirm: (value: string) => void;

  constructor(renderer: CliRenderer, options: AddCodebaseDialogOptions) {
    this.onConfirm = options.onConfirm;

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
      width: "70%",
      minWidth: 40,
      height: 10,
      flexShrink: 0,
      flexDirection: "column",
      border: true,
      title: " Add codebase ",
      borderColor: theme.accent,
      backgroundColor: theme.panel,
      padding: 1,
      rowGap: 1,
    });

    box.add(
      new TextRenderable(renderer, {
        content: t`${bold("Repository directory")}  ${dim("absolute, relative or ~/…")}`,
        fg: theme.text,
      }),
    );

    this.input = new InputRenderable(renderer, {
      flexShrink: 0,
      placeholder: "/home/me/code/project",
      backgroundColor: theme.input,
      textColor: theme.text,
      focusedBackgroundColor: theme.input,
      focusedTextColor: theme.text,
      placeholderColor: theme.muted,
    });
    box.add(this.input);

    this.errorText = new TextRenderable(renderer, { content: "", fg: theme.danger });
    box.add(this.errorText);

    this.input.on(InputRenderableEvents.ENTER, () => this.onConfirm(this.input.value));
    this.root.add(box);
  }

  get visible(): boolean {
    return this.root.visible;
  }

  open(): void {
    this.errorText.content = "";
    this.input.value = "";
    this.root.visible = true;
    this.input.focus();
  }

  close(): void {
    this.root.visible = false;
  }

  setError(message: string): void {
    this.errorText.content = message;
  }
}
