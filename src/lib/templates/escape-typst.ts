export function escapeTypst(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
    .replace(/</g, "\\<")
    .replace(/>/g, "\\>")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/@/g, "\\@")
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
