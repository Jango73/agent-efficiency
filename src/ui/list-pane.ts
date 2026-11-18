import {
  BoxRenderable,
  RenderableEvents,
  SelectRenderable,
  SelectRenderableEvents,
  type CliRenderer,
  type SelectOption,
} from "@opentui/core";
import { theme } from "./theme";

export interface ListPaneOptions {
  title: string;
  emptyText: string;
  onSelectionChange: () => void;
}

/** A titled panel wrapping a select list, with shared focus styling. */
export class ListPane {
  readonly root: BoxRenderable;
  readonly select: SelectRenderable;
  private readonly emptyText: string;
  private readonly onSelectionChange: () => void;
  private suppressEvents = false;

  constructor(renderer: CliRenderer, options: ListPaneOptions) {
    this.emptyText = options.emptyText;
    this.onSelectionChange = options.onSelectionChange;

    this.root = new BoxRenderable(renderer, {
      flexGrow: 1,
      flexBasis: 0,
      minHeight: 0,
      flexDirection: "column",
      border: true,
      title: options.title,
      borderColor: theme.border,
      backgroundColor: theme.panel,
    });

    this.select = new SelectRenderable(renderer, {
      flexGrow: 1,
      minHeight: 0,
      paddingLeft: 1,
      paddingRight: 1,
      options: [],
      showDescription: true,
      showScrollIndicator: true,
      wrapSelection: true,
      backgroundColor: theme.panel,
      focusedBackgroundColor: theme.panelFocus,
      textColor: theme.text,
      focusedTextColor: theme.text,
      selectedBackgroundColor: theme.selection,
      selectedTextColor: theme.text,
      descriptionColor: theme.muted,
      selectedDescriptionColor: theme.muted,
    });
    this.root.add(this.select);

    this.select.on(SelectRenderableEvents.SELECTION_CHANGED, () => {
      if (!this.suppressEvents) this.onSelectionChange();
    });
    this.select.on(SelectRenderableEvents.ITEM_SELECTED, () => {
      if (!this.suppressEvents) this.onSelectionChange();
    });
    this.select.on(RenderableEvents.FOCUSED, () => this.setFocused(true));
    this.select.on(RenderableEvents.BLURRED, () => this.setFocused(false));
  }

  setTitle(title: string): void {
    this.root.title = title;
  }

  setOptions(options: SelectOption[], selectedValue: string | null): void {
    this.suppressEvents = true;
    try {
      this.select.options =
        options.length > 0 ? options : [{ name: this.emptyText, description: "", value: null }];
      const index = options.findIndex((option) => option.value === selectedValue);
      this.select.setSelectedIndex(index >= 0 ? index : 0);
    } finally {
      this.suppressEvents = false;
    }
  }

  get selectedValue(): string | null {
    const value = this.select.getSelectedOption()?.value;
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  focus(): void {
    this.select.focus();
  }

  private setFocused(focused: boolean): void {
    this.root.borderColor = focused ? theme.accent : theme.border;
    this.root.backgroundColor = focused ? theme.panelFocus : theme.panel;
  }
}
