/** Shared palette for every pane. */
export const theme = {
  background: "#0b0f17",
  panel: "#101725",
  panelFocus: "#151f31",
  border: "#26324a",
  accent: "#7aa2f7",
  text: "#c6d0e0",
  muted: "#7583a0",
  success: "#5fd68a",
  warning: "#e3b341",
  danger: "#f7768e",
  selection: "#22304a",
  input: "#0d1420",
} as const;

export function ratioColor(ratio: number | null): string {
  if (ratio === null) return theme.muted;
  if (ratio >= 0.7) return theme.success;
  if (ratio >= 0.4) return theme.warning;
  return theme.danger;
}
