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
}

export function esc(val: string): string {
  return escapeTypst(val).replace(/"/g, '\\"')
}

export function typstStr(s: string): string {
  return `[${esc(s)}]`
}
