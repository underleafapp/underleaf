const SPECIAL_CHARS = new Set(["[", "]", "#", "$", "<", ">", "*", "_", "@", "`"])

export function escapeTypst(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "\\") {
      const next = text[i + 1]
      // An escaped special ("\\#") is already legal Typst: escape only the
      // backslash and keep the following character literal so it is not
      // double-escaped.
      if (next !== undefined && SPECIAL_CHARS.has(next)) {
        out += "\\\\" + next
        i++
        continue
      }
      out += "\\\\"
      continue
    }
    out += SPECIAL_CHARS.has(char) ? "\\" + char : char
  }
  return out
}

export function esc(val: string): string {
  return escapeTypst(val).replace(/"/g, '\\"')
}

export function typstStr(s: string): string {
  return `[${esc(s)}]`
}

export function sanitizeLabel(name: string): string {
  return (name || "")
    .trim()
    .replace(/[^A-Za-z0-9_.:-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function normalizeColor(c?: string | null): string | undefined {
  if (!c || typeof c !== "string") return undefined
  const hex = c.trim().replace(/^#/, "")
  if (/^[0-9a-fA-F]{3}$/.test(hex)) return `#${hex.toLowerCase()}`
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`
  return undefined
}
