const SPECIAL_CHARS = new Set(["[", "]", "#", "$", "<", ">", "*", "_", "@", "`"])

export function sanitizeTypstText(text: string): string {
  return Array.from(text).filter((char) =>
    char !== "\uFFFD" && (char >= " " || char === "\n" || char === "\t")
  ).join("")
}

export function escapeTypst(text: string): string {
  let out = ""
  const sanitized = sanitizeTypstText(text)
  for (let i = 0; i < sanitized.length; i++) {
    const char = sanitized[i]
    if (char === "\\") {
      const next = sanitized[i + 1]
      // An escaped special in source text (e.g. "\\$" or "\\#") should remain
      // a valid Typst escaped special ("\\$" or "\\#"), rather than a line break ("\\\\").
      if (next !== undefined && (SPECIAL_CHARS.has(next) || next === "/" || next === "=")) {
        out += "\\" + next
        i++
        continue
      }
      out += "\\\\"
      continue
    }
    if (char === "/" && sanitized[i + 1] === "/") {
      out += "\\/\\/"
      i++
      continue
    }
    // A standalone slash at the beginning of a Typst markup line is parsed as
    // syntax rather than text. Slash-command cancellation intentionally leaves
    // a literal "/" behind, so escape every remaining slash as text too.
    if (char === "/") {
      out += "\\/"
      continue
    }
    // At the start of a markup line these are Typst heading/list markers.
    // Escape them in ordinary editor text so a soft return cannot turn text
    // such as "- pending" into a list item during PDF export.
    if ((char === "=" || char === "-" || char === "+") && (i === 0 || sanitized[i - 1] === "\n")) {
      out += "\\" + char
      continue
    }
    out += SPECIAL_CHARS.has(char) ? "\\" + char : char
  }
  return out
}

export function esc(val: string): string {
  return escapeTypst(val).replace(/"/g, '\\"')
}

/** Escape a value used inside a Typst string literal. */
export function escapeTypstString(text: string): string {
  return sanitizeTypstText(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

/** Return a URL that is safe to place in a Typst link, or undefined. */
export function normalizeTypstUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const url = value.trim()
  if (!url) return undefined
  // Typst emits clickable PDF links. Keep ordinary web/mail/telephone links
  // and relative document links, but never pass executable or opaque schemes.
  if (/^[a-z][a-z\d+.-]*:/i.test(url) && !/^(?:https?|mailto|tel|ftp):/i.test(url)) return undefined
  return url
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
