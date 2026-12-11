/**
 * A terminal screenshot drawn from text: a window with a title bar, prompt and command
 * lines told apart from output, and the colors the program asked for (ANSI escapes).
 *
 * One drawing serves the editor and the PDF. `crates/underleaf-render/src/terminal.rs` is a
 * line-for-line port that must produce the same bytes (`crates/underleaf-render/tests/gen-terminals.ts`
 * records the cases it is checked against). Every coordinate is a whole number so both sides
 * print them the same way.
 */

export type TerminalTheme = "dark" | "light"
export type TerminalChrome = "mac" | "plain" | "none"

export interface TerminalSvg {
  svg: string
  width: number
  height: number
  description: string
}

const CHAR_W = 8
const LINE_H = 20
const PAD_X = 16
const PAD_Y = 14
const BAR_H = 36
const MIN_COLS = 80
const MAX_LINES = 400
const MAX_TITLE = 80
const FONT_SIZE = "13.3"
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace"
const SANS = "Inter, -apple-system, 'Segoe UI', sans-serif"

interface Palette {
  bg: string
  fg: string
  command: string
  bar: string
  border: string
  muted: string
  ansi: readonly string[]
}

const PALETTES: Record<TerminalTheme, Palette> = {
  dark: {
    bg: "#1c1c1e",
    fg: "#d1d7e0",
    command: "#f0f3f6",
    bar: "#2a2a2d",
    border: "#3b3b3f",
    muted: "#8b8f98",
    ansi: ["#4b4b4b", "#e5534b", "#57ab5a", "#c69026", "#539bf5", "#b083f0", "#39c5cf", "#adbac7", "#768390", "#ff938a", "#6bc46d", "#daaa3f", "#6cb6ff", "#dcbdfb", "#56d4dd", "#cdd9e5"],
  },
  light: {
    bg: "#fafafa",
    fg: "#24292f",
    command: "#111418",
    bar: "#ececee",
    border: "#d4d4d8",
    muted: "#6e7781",
    ansi: ["#24292f", "#cf222e", "#116329", "#9a6700", "#0969da", "#8250df", "#1b7c83", "#6e7781", "#57606a", "#a40e26", "#1a7f37", "#bf8700", "#218bff", "#a475f9", "#3192aa", "#8c959f"],
  },
}

interface Style {
  fg?: string
  bg?: string
  bold: boolean
  dim: boolean
  italic: boolean
  underline: boolean
  inverse: boolean
}

type Role = "output" | "prompt" | "command"

interface Cell {
  ch: string
  width: number
  style: Style
  role: Role
}

const PLAIN: Style = { bold: false, dim: false, italic: false, underline: false, inverse: false }

// Escapes written out as text (an agent's JSON or a pasted script) become the real thing.
const WRITTEN_ESCAPE = /(?:\\x1[bB]|\\033|\\e|\\u001[bB]|␛)(?=\[)/g
const PROMPT = /^((?:[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+(?::[^\s$#%❯]*)?[ ]?)?)([$%❯#]|>>>)(?:[ ](.*))?$/

export interface TerminalFields {
  source: string
  title: string
  theme: TerminalTheme
  chrome: TerminalChrome
}

/** The block's fields with their defaults. */
export function normalizeTerminalData(node: Record<string, unknown>): TerminalFields {
  return {
    source: typeof node.source === "string" ? node.source : "",
    title: typeof node.title === "string" ? node.title : "",
    theme: node.theme === "light" ? "light" : "dark",
    chrome: node.chrome === "plain" || node.chrome === "none" ? node.chrome : "mac",
  }
}

function hex2(n: number): string {
  return n.toString(16).padStart(2, "0")
}

function color256(n: number, palette: Palette): string | undefined {
  if (n < 0 || n > 255 || !Number.isInteger(n)) return undefined
  if (n < 16) return palette.ansi[n]
  if (n < 232) {
    const level = (v: number) => (v === 0 ? 0 : 55 + v * 40)
    const i = n - 16
    return `#${hex2(level(Math.floor(i / 36)))}${hex2(level(Math.floor(i / 6) % 6))}${hex2(level(i % 6))}`
  }
  const gray = 8 + (n - 232) * 10
  return `#${hex2(gray)}${hex2(gray)}${hex2(gray)}`
}

function applySgr(style: Style, params: string, palette: Palette): Style {
  const codes = params === "" ? [0] : params.split(/[;:]/).map((p) => (p === "" ? 0 : /^[0-9]+$/.test(p) ? Math.min(Number(p), 1e9) : -1))
  let next = { ...style }
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]
    if (code === 0) next = { ...PLAIN }
    else if (code === 1) next.bold = true
    else if (code === 2) next.dim = true
    else if (code === 3) next.italic = true
    else if (code === 4) next.underline = true
    else if (code === 7) next.inverse = true
    else if (code === 22) { next.bold = false; next.dim = false }
    else if (code === 23) next.italic = false
    else if (code === 24) next.underline = false
    else if (code === 27) next.inverse = false
    else if (code >= 30 && code <= 37) next.fg = palette.ansi[code - 30]
    else if (code >= 90 && code <= 97) next.fg = palette.ansi[code - 90 + 8]
    else if (code >= 40 && code <= 47) next.bg = palette.ansi[code - 40]
    else if (code >= 100 && code <= 107) next.bg = palette.ansi[code - 100 + 8]
    else if (code === 39) delete next.fg
    else if (code === 49) delete next.bg
    else if (code === 38 || code === 48) {
      let value: string | undefined
      if (codes[i + 1] === 5) {
        value = color256(codes[i + 2] ?? -1, palette)
        i += 2
      } else if (codes[i + 1] === 2) {
        const [r, g, b] = [codes[i + 2], codes[i + 3], codes[i + 4]]
        if ([r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) value = `#${hex2(r)}${hex2(g)}${hex2(b)}`
        i += 4
      }
      if (value !== undefined) {
        if (code === 38) next.fg = value
        else next.bg = value
      }
    }
  }
  return next
}

/** Wide (two column) characters: CJK, full-width forms and emoji. */
function charWidth(cp: number): number {
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2
  return 1
}

/** Reads one line into cells. `style` carries from line to line, as in a real terminal. */
function parseLine(line: string, style: Style, palette: Palette): { cells: Cell[]; style: Style } {
  // A carriage return rewinds the line (progress bars): the last piece that has anything in it wins.
  const pieces = line.split("\r")
  let chosenIndex = -1
  pieces.forEach((piece, index) => {
    if (piece !== "") chosenIndex = index
  })
  const chosen = chosenIndex < 0 ? "" : pieces[chosenIndex]
  let current = style
  // Escapes in a piece that is dropped still change the colors that follow.
  for (let index = 0; index < chosenIndex; index++) {
    for (const m of pieces[index].matchAll(/\x1b\[([0-9;:]*)m/g)) current = applySgr(current, m[1], palette)
  }
  const cells: Cell[] = []
  let col = 0
  const chars = Array.from(chosen)
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (ch === "\x1b") {
      const next = chars[i + 1]
      if (next === "[") {
        let j = i + 2
        let params = ""
        while (j < chars.length && /[0-9;:?<=>]/.test(chars[j])) params += chars[j++]
        while (j < chars.length && /[ -/]/.test(chars[j])) j++
        const final = chars[j]
        if (final === "m") current = applySgr(current, params, palette)
        i = final === undefined ? chars.length : j
      } else if (next === "]") {
        let j = i + 2
        while (j < chars.length && chars[j] !== "\x07" && !(chars[j] === "\x1b" && chars[j + 1] === "\\")) j++
        i = chars[j] === "\x1b" ? j + 1 : j
      } else {
        i += next === undefined ? 0 : 1
      }
      continue
    }
    if (ch === "\t") {
      const stop = (Math.floor(col / 8) + 1) * 8
      while (col < stop) cells.push({ ch: " ", width: 1, style: current, role: "output" }), col++
      continue
    }
    const cp = ch.codePointAt(0) ?? 0
    if (cp < 0x20 || cp === 0x7f) continue
    const width = charWidth(cp)
    cells.push({ ch, width, style: current, role: "output" })
    col += width
  }
  return { cells, style: current }
}

const isPlain = (s: Style) => s.fg === undefined && s.bg === undefined && !s.bold && !s.dim && !s.inverse

/** Marks the prompt and the command on a line that looks like one. Returns whether it is a bare prompt. */
function markPrompt(cells: Cell[]): boolean {
  const text = cells.map((c) => c.ch).join("")
  const m = PROMPT.exec(text)
  if (!m) return false
  const prefix = m[1]
  const marker = m[2]
  if (marker === "#" && prefix === "") return false
  const promptLen = Array.from(prefix + marker).length
  const commandStart = promptLen + (m[3] === undefined ? 0 : 1)
  cells.forEach((cell, index) => {
    if (!isPlain(cell.style)) return
    if (index < promptLen) cell.role = "prompt"
    else if (index >= commandStart) cell.role = "command"
  })
  return m[3] === undefined || m[3] === ""
}

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

interface Run {
  col: number
  cols: number
  text: string
  style: Style
  role: Role
}

function sameStyle(a: Style, b: Style): boolean {
  return a.fg === b.fg && a.bg === b.bg && a.bold === b.bold && a.dim === b.dim && a.italic === b.italic && a.underline === b.underline && a.inverse === b.inverse
}

const trimSpaces = (text: string) => text.replace(/^ +| +$/g, "")

function runsOf(cells: Cell[]): Run[] {
  const runs: Run[] = []
  let col = 0
  for (const cell of cells) {
    const last = runs[runs.length - 1]
    if (last && last.role === cell.role && sameStyle(last.style, cell.style)) {
      last.text += cell.ch
      last.cols += cell.width
    } else {
      runs.push({ col, cols: cell.width, text: cell.ch, style: cell.style, role: cell.role })
    }
    col += cell.width
  }
  return runs
}

export function renderTerminalSvg(node: Record<string, unknown>): TerminalSvg {
  const fields = normalizeTerminalData(node)
  const palette = PALETTES[fields.theme]
  const normalized = fields.source.replace(/\r\n/g, "\n").replace(WRITTEN_ESCAPE, "\x1b").replace(/\n+$/, "")
  const lines = normalized.split("\n").slice(0, MAX_LINES)

  let style: Style = { ...PLAIN }
  const rows: Cell[][] = []
  let cursorRow = -1
  lines.forEach((line, index) => {
    const parsed = parseLine(line, style, palette)
    style = parsed.style
    const bare = markPrompt(parsed.cells)
    if (bare && index === lines.length - 1) cursorRow = index
    rows.push(parsed.cells)
  })

  const widthOf = (cells: Cell[]) => cells.reduce((sum, c) => sum + c.width, 0)
  const cols = Math.max(MIN_COLS, ...rows.map(widthOf))
  const width = cols * CHAR_W + PAD_X * 2
  const bar = fields.chrome === "none" ? 0 : BAR_H
  const height = bar + PAD_Y * 2 + rows.length * LINE_H
  const top = bar + PAD_Y

  const out: string[] = []
  const firstCommand = rows.map((cells) => cells.filter((c) => c.role === "command").map((c) => c.ch).join("")).map(trimSpaces).find((t) => t !== "")
  const description = fields.title !== "" ? `Terminal: ${fields.title}` : firstCommand !== undefined ? `Terminal: ${firstCommand}` : "Terminal output"
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(description)}" font-family="${MONO}" font-size="${FONT_SIZE}">`)
  out.push(`<rect width="${width}" height="${height}" rx="10" fill="${palette.border}"/>`)
  out.push(`<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="9" fill="${palette.bg}"/>`)
  if (bar > 0) {
    out.push(`<path d="M1 ${bar} V10 a9 9 0 0 1 9 -9 H${width - 10} a9 9 0 0 1 9 9 V${bar} Z" fill="${palette.bar}"/>`)
    out.push(`<rect x="1" y="${bar}" width="${width - 2}" height="1" fill="${palette.border}"/>`)
    if (fields.chrome === "mac") {
      out.push(`<circle cx="20" cy="18" r="6" fill="#ff5f57"/><circle cx="40" cy="18" r="6" fill="#febc2e"/><circle cx="60" cy="18" r="6" fill="#28c840"/>`)
    }
    if (fields.title !== "") {
      const chars = Array.from(fields.title)
      const title = chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join("")}…` : fields.title
      out.push(`<text x="${width / 2}" y="23" text-anchor="middle" font-family="${SANS}" font-size="12" fill="${palette.muted}">${esc(title)}</text>`)
    }
  }

  rows.forEach((cells, row) => {
    const y = top + row * LINE_H
    for (const run of runsOf(cells)) {
      const s = run.style
      let fg = s.fg ?? (run.role === "prompt" ? palette.ansi[10] : run.role === "command" ? palette.command : palette.fg)
      let bg = s.bg
      if (s.inverse) {
        const swapped = bg ?? palette.bg
        bg = fg
        fg = swapped
      }
      const x = PAD_X + run.col * CHAR_W
      if (bg !== undefined) out.push(`<rect x="${x}" y="${y}" width="${run.cols * CHAR_W}" height="${LINE_H}" fill="${bg}"/>`)
      const body = trimSpaces(run.text)
      const lead = run.text.length - run.text.replace(/^ +/, "").length
      if (body === "") continue
      const attrs = [
        `x="${x + lead * CHAR_W}"`,
        `y="${y + 14}"`,
        `fill="${fg}"`,
        s.bold || run.role === "prompt" ? 'font-weight="700"' : "",
        s.italic ? 'font-style="italic"' : "",
        s.underline ? 'text-decoration="underline"' : "",
        s.dim ? 'opacity="0.6"' : "",
        'xml:space="preserve"',
      ].filter(Boolean)
      out.push(`<text ${attrs.join(" ")}>${esc(body)}</text>`)
    }
    if (row === cursorRow) {
      out.push(`<rect x="${PAD_X + widthOf(cells) * CHAR_W + (cells.length > 0 && cells[cells.length - 1].ch === " " ? 0 : CHAR_W)}" y="${y + 2}" width="${CHAR_W}" height="16" fill="${palette.fg}" opacity="0.7"/>`)
    }
  })
  out.push("</svg>")
  return { svg: out.join("\n"), width, height, description }
}
