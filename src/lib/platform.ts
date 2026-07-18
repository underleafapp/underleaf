export function isMac(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|iPod|iPhone|iPad/.test(navigator.platform)
}

export function modDisplay(shortcut: string): string {
  if (isMac()) return shortcut
  return shortcut
    .replace(/⌘⇧/g, "Ctrl+Shift+")
    .replace(/⇧⌘/g, "Ctrl+Shift+")
    .replace(/⌘/g, "Ctrl+")
    .replace(/⇧/g, "Shift+")
    .replace(/⌥/g, "Alt+")
    .replace(/⏎/g, "Enter")
}
