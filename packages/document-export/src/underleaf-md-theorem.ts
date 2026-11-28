import { isTheoremKind, type TheoremKind } from "@underleaf/document-core/theorem"
import { MAX_ID_LENGTH } from "./underleaf-md-shared"

/**
 * Theorem-like blocks are pandoc fenced divs:
 *
 *     ::: {.theorem #thm-main title="Main result"}
 *     Body blocks…
 *     :::
 *
 * The class is the kind (`.theorem`, `.lemma`, … `.proof`), `#id` names the
 * block and `title="…"` is a JSON string. Anything else inside the braces
 * leaves the line as ordinary text, so only the exact spelling the codec
 * writes is a theorem.
 */

/** `::: {attributes}` at the start of a line. Group 1 is the colon run, group 2 the attributes. */
export const DIV_OPENER = /^(:{3,})[ \t]*\{(.*)\}[ \t]*$/
/** A closing `:::` line (any run of three or more colons). */
export const DIV_CLOSER = /^ {0,3}:{3,}[ \t]*$/

export interface TheoremAttributes {
  kind: TheoremKind
  id?: string
  title?: string
}

const TOKEN = new RegExp(`[ \\t]*(?:\\.([a-z]+)|#([^\\s{}\\\\]{1,${MAX_ID_LENGTH}})|title=("(?:[^"\\\\]|\\\\.)*"))`, "y")

export function parseTheoremAttributes(text: string): TheoremAttributes | null {
  let kind: TheoremKind | undefined
  let id: string | undefined
  let title: string | undefined
  let at = 0
  for (;;) {
    TOKEN.lastIndex = at
    const match = TOKEN.exec(text)
    if (!match) break
    at = TOKEN.lastIndex
    if (match[1] !== undefined) {
      if (kind !== undefined || !isTheoremKind(match[1])) return null
      kind = match[1]
    } else if (match[2] !== undefined) {
      if (id !== undefined) return null
      id = match[2]
    } else {
      if (title !== undefined) return null
      try {
        const decoded: unknown = JSON.parse(match[3]!)
        if (typeof decoded !== "string" || decoded === "") return null
        title = decoded
      } catch { return null }
    }
  }
  if (kind === undefined || text.slice(at).trim() !== "") return null
  return { kind, ...(id === undefined ? {} : { id }), ...(title === undefined ? {} : { title }) }
}

export function formatTheoremAttributes(attributes: TheoremAttributes): string {
  return `{.${attributes.kind}${attributes.id === undefined ? "" : ` #${attributes.id}`}${attributes.title === undefined ? "" : ` title=${JSON.stringify(attributes.title)}`}}`
}

/**
 * Index of the line that closes the div whose body starts at `from`, or -1.
 * Code fences are skipped and nested openers must be closed first.
 */
export function findDivClose(lines: readonly string[], from: number): number {
  let depth = 0
  let fence: { char: string; length: number } | null = null
  for (let index = from; index < lines.length; index += 1) {
    const line = lines[index]!
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null
      continue
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (open) { fence = { char: open[1]![0]!, length: open[1]!.length }; continue }
    const opener = DIV_OPENER.exec(line)
    if (opener && parseTheoremAttributes(opener[2]!)) { depth += 1; continue }
    if (DIV_CLOSER.test(line)) {
      if (depth === 0) return index
      depth -= 1
    }
  }
  return -1
}
