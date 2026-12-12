export type WindowsTerminalShortcut = "copy" | "paste" | "interrupt";

export function getWindowsTerminalShortcut(
  key: string,
  modifiers: { isWindows: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  hasSelection: boolean
): WindowsTerminalShortcut | null {
  if (!modifiers.isWindows || !modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) {
    return null;
  }

  switch (key.toLowerCase()) {
    case "c":
      return hasSelection ? "copy" : "interrupt";
    case "v":
      return "paste";
    default:
      return null;
  }
}