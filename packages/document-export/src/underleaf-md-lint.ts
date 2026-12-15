import { THEOREM_KINDS } from "@underleaf/document-core/theorem"
import { DIV_CLOSER, DIV_OPENER, parseDivAttributes } from "./underleaf-md-div"
import { imageAttributes } from "./underleaf-md-shared"

/**
 * Source-level checks and one pandoc form, run before parsing. Each problem here used to surface
 * only as its consequences (literal `:::` text, "citation key fig-a is not in the bibliography"),
 * which sent agents fixing the wrong thing. These name the cause, on the line where it is.
 */

interface Diagnostic { code: string; severity: "error" | "warning" | "info"; message: string }

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const ESCAPED_FENCE = /^ {0,3}(?:\\`){3,}/
const FIGURE_DIV = /^(:{3,})[ \t]*\{[ \t]*\.figure((?:[ \t]+(?:#[^\s{}]+|[a-z]+="(?:[^"\\]|\\.)*"))*)[ \t]*\}[ \t]*$/
const DIV_CLASSES: readonly string[] = [...THEOREM_KINDS, "callout", "columns", "column", "figure"]
const SUPPORTED = DIV_CLASSES.join(", ")

/** Lines outside code fences, with their index. */
function* proseLines(lines: readonly string[]): Generator<[string, number]> {
  let fence: { char: string; length: number } | null = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    const match = FENCE.exec(line)
    if (fence) {
      if (match && match[1]![0] === fence.char && match[1]!.length >= fence.length && !/\S/.test(match[2]!.replace(/\{#[^\s{}]+\}/, ""))) fence = null
      continue
    }
    if (match) { fence = { char: match[1]![0]!, length: match[1]!.length }; continue }
    yield [line, index]
  }
}

/**
 * Pandoc's figure div around one figure fence, `::: {.figure #fig-a caption="…"}` … `:::`:
 * its ID and caption belong to the fence inside, which is how Underleaf writes it.
 */
export function unwrapFigureDivs(markdown: string): string {
  const lines = markdown.split("\n")
  const out: string[] = []
  const prose = new Set([...proseLines(lines)].map(([, index]) => index))
  for (let index = 0; index < lines.length; index += 1) {
    const figure = prose.has(index) ? FIGURE_DIV.exec(lines[index]!) : null
    if (!figure) { out.push(lines[index]!); continue }
    // The body must be exactly one fence, then the closing colons.
    let start = index + 1
    while (start < lines.length && !lines[start]!.trim()) start += 1
    const open = FENCE.exec(lines[start] ?? "")
    let end = start + 1
    while (open && end < lines.length && !(FENCE.exec(lines[end]!)?.[1]?.[0] === open[1]![0] && FENCE.exec(lines[end]!)![1]!.length >= open[1]!.length)) end += 1
    let close = end + 1
    while (close < lines.length && !lines[close]!.trim()) close += 1
    if (!open || end >= lines.length || !DIV_CLOSER.test(lines[close] ?? "")) { out.push(lines[index]!); continue }
    const attributes = figure[2]!.trim()
    const info = open[2]!
    const id = /#([^\s{}]+)/.exec(attributes)?.[1]
    const rest = attributes.replace(/#[^\s{}]+/, "").trim()
    const hasId = /\{#[^\s{}]+\}/.test(info)
    const merged = `${info.replace(/\s+$/, "")}${id && !hasId ? ` {#${id}}` : ""}${rest ? ` ${rest}` : ""}`
    out.push(`${open[1]}${merged}`, ...lines.slice(start + 1, end + 1))
    index = close
  }
  return out.join("\n")
}

/** Errors for source the parser would print as literal text, named at their line. */
export function lintMarkdownSource(markdown: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  for (const [line, index] of proseLines(markdown.split("\n"))) {
    if (ESCAPED_FENCE.test(line)) {
      diagnostics.push({ code: "markdown-escaped-fence", severity: "error", message: `Line ${index + 1} starts with escaped backticks (\\\`\\\`\\\`), which print as literal text. Write a fence with plain backticks: \`\`\`${line.replace(/^\s*(?:\\`)+/, "").slice(0, 30)}` })
      continue
    }
    const image = imageAttributes(line)
    if (image?.dropped.length) diagnostics.push({ code: "markdown-image-attributes", severity: "warning", message: `Line ${index + 1}: a picture takes only {#id} after it in Markdown, so ${image.dropped.join(" ")} was left out. Set it afterwards with setElementProperties (width "50%", align "center").` })
    const div = DIV_OPENER.exec(line)
    if (div && !parseDivAttributes(div[2]!) && !FIGURE_DIV.test(line)) {
      const name = /\.([A-Za-z][\w-]*)/.exec(div[2]!)?.[1]
      const written = `"::: {${div[2]!.trim().slice(0, 60)}}"`
      diagnostics.push(name && DIV_CLASSES.includes(name)
        ? { code: "markdown-div-invalid", severity: "error", message: `Line ${index + 1}: ${written} has attributes .${name} does not take (theorems take #id and title="…"; callouts variant, icon and title; columns nothing; a column width="50%"), so it prints as literal text.` }
        : { code: "markdown-div-unknown", severity: "error", message: `Line ${index + 1}: ${written} is not an Underleaf block${name ? ` (.${name})` : ""}, so it prints as literal text. Divs are ${SUPPORTED}; headline numbers and timelines are an \`\`\`entry fence; figures are \`\`\`chart, \`\`\`plot, \`\`\`mermaid, \`\`\`terminal or \`\`\`drawing fences.` })
    }
  }
  diagnostics.push(...raggedTables(markdown.split("\n")))
  diagnostics.push(...unclosedBlocks(markdown.split("\n")))
  return diagnostics
}

const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/

/** The cells of a table row: split at pipes that are not escaped, without the outer ones. */
function tableCells(line: string): number {
  let inner = line.trim()
  if (inner.startsWith("|")) inner = inner.slice(1)
  if (inner.endsWith("|") && !inner.endsWith("\\|")) inner = inner.slice(0, -1)
  let cells = 1
  let escaped = false
  for (const ch of inner) {
    if (ch === "|" && !escaped) cells += 1
    escaped = ch === "\\" && !escaped
  }
  return cells
}

/** Table rows with more cells than the header: the extra cells are dropped. */
function raggedTables(lines: readonly string[]): Diagnostic[] {
  const prose = new Set([...proseLines([...lines])].map(([, index]) => index))
  const out: Diagnostic[] = []
  for (const index of [...prose].sort((a, b) => a - b)) {
    const next = lines[index + 1]
    if (next === undefined || !lines[index]!.includes("|") || !next.includes("-") || !TABLE_DELIMITER.test(next) || !prose.has(index + 1)) continue
    const columns = tableCells(lines[index]!)
    for (let row = index + 2; row < lines.length && prose.has(row) && lines[row]!.includes("|") && lines[row]!.trim() !== ""; row += 1) {
      const cells = tableCells(lines[row]!)
      if (cells > columns) {
        const extra = cells - columns
        out.push({ code: "markdown-table-ragged", severity: "warning", message: `Line ${row + 1}: this table row has ${cells} cells but the table has ${columns} columns, so the last ${extra === 1 ? "cell is" : `${extra} cells are`} dropped. Add the column to the header and its --- row, or merge the cells.` })
      }
    }
  }
  return out
}

/** A code fence or div still open at the end: everything after its opener became its content. */
function unclosedBlocks(lines: readonly string[]): Diagnostic[] {
  const out: Diagnostic[] = []
  let fence: { char: string; length: number; opener: number } | null = null
  const divs: number[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    const match = FENCE.exec(line)
    if (fence) {
      if (match && match[1]![0] === fence.char && match[1]!.length >= fence.length && !/\S/.test(match[2]!.replace(/\{#[^\s{}]+\}/, ""))) fence = null
      continue
    }
    if (match) { fence = { char: match[1]![0]!, length: match[1]!.length, opener: index }; continue }
    if (DIV_OPENER.test(line)) divs.push(index)
    else if (DIV_CLOSER.test(line)) divs.pop()
  }
  if (fence) {
    const rest = lines.length - fence.opener - 1
    out.push({ code: "markdown-fence-unclosed", severity: "warning", message: `The code fence opened on line ${fence.opener + 1} is never closed, so the ${rest} line${rest === 1 ? "" : "s"} after it became code. Close it with a line of the same backticks.` })
  }
  if (divs.length > 0) out.push({ code: "markdown-div-unclosed", severity: "warning", message: `The ::: block opened on line ${divs[0]! + 1} is never closed, so everything after it went inside it. Close it with a line of :::.` })
  return out
}
