/** Whether activating a terminal hyperlink should open it in the system browser. */
export function shouldOpenTerminalLink(
  uri: string,
  mods: { metaKey: boolean; ctrlKey: boolean },
  isMac: boolean
): boolean {
  if (!(isMac ? mods.metaKey : mods.ctrlKey)) return false;
  try {
    const { protocol } = new URL(uri);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}
