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
  const names: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', purple: '#800080', fuchsia: '#ff00ff', lime: '#00ff00', olive: '#808000', navy: '#000080', teal: '#008080', aqua: '#00ffff', transparent: '#00000000' }
  if (Object.hasOwn(names, c.trim().toLowerCase())) return names[c.trim().toLowerCase()]
  const hex = c.trim().replace(/^#/, "")
  if (/^[0-9a-fA-F]{3}$/.test(hex)) return `#${hex.toLowerCase()}`
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`
  if (/^[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.toLowerCase()}`
  const rgba = c.trim().match(/^rgba?\(\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)(?:\s*,\s*(-?[\d.]+)(%?))?\s*\)$/i)
  if (rgba) {
    const channels = [1, 3, 5].map(i => Math.round(Number(rgba[i]) * (rgba[i + 1] ? 2.55 : 1)))
    const alpha = rgba[7] === undefined ? 1 : Number(rgba[7]) / (rgba[8] ? 100 : 1)
    if (channels.some(n => !Number.isFinite(n) || n < 0 || n > 255) || alpha < 0 || alpha > 1) return undefined
    const bytes = [...channels, ...(alpha < 1 ? [Math.round(alpha * 255)] : [])]
    return `#${bytes.map(n => n.toString(16).padStart(2, "0")).join("")}`
  }
  return undefined
}
