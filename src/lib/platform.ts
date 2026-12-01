export function isMac(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|iPod|iPhone|iPad/.test(navigator.platform)
}

const MODIFIER_LABELS: Record<string, { mac: string; win: string }> = {
  Cmd: { mac: "⌘", win: "Ctrl" },
  Alt: { mac: "⌥", win: "Alt" },
  Shift: { mac: "⇧", win: "Shift" },
}

const SYMBOL_TO_MOD: Record<string, string> = { "⌘": "Cmd", "⌥": "Alt", "⇧": "Shift" }

const KEY_GLYPHS: Record<string, string> = {
  Enter: "⏎",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
}

function parseToken(token: string): { mods: string[]; key: string } {
  if (token === "Cmd" || token === "Ctrl") return { mods: ["Cmd"], key: "" }
  if (token === "Alt") return { mods: ["Alt"], key: "" }
  if (token === "Shift") return { mods: ["Shift"], key: "" }

  const mods: string[] = []
  let rest = token
  for (const [symbol, mod] of Object.entries(SYMBOL_TO_MOD)) {
    if (rest.includes(symbol)) {
      mods.push(mod)
      rest = rest.replaceAll(symbol, "")
    }
  }
  return { mods, key: rest }
}

/**
 * Renders a canonical shortcut string (e.g. "Cmd+Shift+K", "Cmd+Alt+Y",
 * "Cmd+Enter") with platform-appropriate modifier keys:
 * "⇧⌘K" / "⌥⌘Y" / "⌘⏎" on macOS, "Ctrl+Shift+K" / "Ctrl+Alt+Y" / "Ctrl+⏎" elsewhere.
 * Legacy symbol strings ("⌘Z", "⌘⇧Z") are normalized defensively.
 */
export function modDisplay(shortcut: string): string {
  const mac = isMac()

  const mods: string[] = []
  const keys: string[] = []
  for (const token of shortcut.split("+")) {
    const { mods: tokenMods, key } = parseToken(token)
    for (const mod of tokenMods) {
      if (!mods.includes(mod)) mods.push(mod)
    }
    if (key) keys.push(key)
  }

  // macOS menu convention: Shift, Option, Command. Windows/Linux: Ctrl, Alt, Shift.
  const order: Record<string, number> = mac ? { Shift: 0, Alt: 1, Cmd: 2 } : { Cmd: 0, Alt: 1, Shift: 2 }
  const sortedMods = [...mods].sort((a, b) => order[a] - order[b])

  const separator = mac ? "" : "+"
  const modStr = sortedMods.map((m) => MODIFIER_LABELS[m][mac ? "mac" : "win"]).join(separator)
  const keyStr = keys.map((k) => KEY_GLYPHS[k] ?? k).join(separator)

  if (!keyStr) return modStr
  return modStr ? `${modStr}${separator}${keyStr}` : keyStr
}

/** One key cap of a shortcut ("⌘", "⇧", "Enter", "B") as this platform names it. */
export function keyCapLabel(key: string): string {
  const mod = SYMBOL_TO_MOD[key] ?? (key === "Cmd" || key === "Ctrl" ? "Cmd" : key === "Alt" || key === "Shift" ? key : undefined)
  return mod ? MODIFIER_LABELS[mod][isMac() ? "mac" : "win"] : key
}
