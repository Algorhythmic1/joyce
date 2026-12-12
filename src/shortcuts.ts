/** The editor's Mod bindings use Command on macOS and Control elsewhere. */
export const shortcut = (keys: string) => /Mac|iPhone|iPad/.test(navigator.platform)
  ? keys
  : keys.replaceAll("⇧⌘", "Ctrl+Shift+").replaceAll("⌘", "Ctrl+");
