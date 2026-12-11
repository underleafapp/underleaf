import { isCalloutVariant, type CalloutVariantId } from "@underleaf/document-core/callout"
import { isTheoremKind, type TheoremKind } from "@underleaf/document-core/theorem"
import { MAX_ID_LENGTH } from "./underleaf-md-shared"

/**
 * Container blocks are pandoc fenced divs:
 *
 *     ::: {.theorem #thm-main title="Main result"}
 *     Body blocks…
 *     :::
 *
 * The class names the block: a theorem kind (`.theorem`, `.lemma`, … `.proof`),
 * `.callout`, `.columns`, or `.column` (only inside `.columns`). `#id` names the
 * block and `key="…"` values are JSON strings: `title` (theorems and callouts),
 * `variant` and `icon` (callouts), `width` (columns, like "50%"). Anything else
 * inside the braces leaves the line as ordinary text, so only the exact
 * spelling the codec writes is a div.
 */

/** `::: {attributes}` at the start of a line. Group 1 is the colon run, group 2 the attributes. */
export const DIV_OPENER = /^(:{3,})[ \t]*\{(.*)\}[ \t]*$/
/** A closing `:::` line (any run of three or more colons). */
export const DIV_CLOSER = /^ {0,3}:{3,}[ \t]*$/

export type DivAttributes =
  | { kind: TheoremKind; id?: string; title?: string }
  | { kind: "callout"; id?: string; title?: string; variant?: CalloutVariantId; icon?: string }
  | { kind: "columns"; id?: string }
  | { kind: "column"; id?: string; width?: string }

export type DivKind = DivAttributes["kind"]

const KEYS_BY_KIND: Readonly<Record<"callout" | "columns" | "column" | "theorem", readonly string[]>> = {
  theorem: ["title"],
  callout: ["variant", "icon", "title"],
  columns: [],
  column: ["width"],
}

const TOKEN = new RegExp(`[ \\t]*(?:\\.([a-z]+)|#([^\\s{}\\\\]{1,${MAX_ID_LENGTH}})|([a-z]+)=("(?:[^"\\\\]|\\\\.)*"))`, "y")

function isDivClass(value: string): value is DivKind {
  return value === "callout" || value === "columns" || value === "column" || isTheoremKind(value)
}

export function parseDivAttributes(text: string): DivAttributes | null {
  let kind: DivKind | undefined
  let id: string | undefined
  const values: Record<string, string> = {}
  let at = 0
  for (;;) {
    TOKEN.lastIndex = at
    const match = TOKEN.exec(text)
    if (!match) break
    at = TOKEN.lastIndex
    if (match[1] !== undefined) {
      if (kind !== undefined || !isDivClass(match[1])) return null
      kind = match[1]
    } else if (match[2] !== undefined) {
      if (id !== undefined) return null
      id = match[2]
    } else {
      const key = match[3]!
      if (key in values) return null
      try {
        const decoded: unknown = JSON.parse(match[4]!)
        if (typeof decoded !== "string" || decoded === "") return null
        values[key] = decoded
      } catch { return null }
    }
  }
  if (kind === undefined || text.slice(at).trim() !== "") return null
  const allowed = KEYS_BY_KIND[isTheoremKind(kind) ? "theorem" : kind as "callout" | "columns" | "column"]
  if (Object.keys(values).some((key) => !allowed.includes(key))) return null
  if (values.variant !== undefined && !isCalloutVariant(values.variant)) return null
  return { kind, ...(id === undefined ? {} : { id }), ...values } as DivAttributes
}

/** The attribute braces for a div, keys in a fixed order so the codec always writes the same spelling. */
export function formatDivAttributes(attributes: DivAttributes): string {
  const parts = [`.${attributes.kind}`]
  if (attributes.id !== undefined) parts.push(`#${attributes.id}`)
  const values = attributes as Record<string, unknown>
  for (const key of ["variant", "icon", "width", "title"]) {
    if (typeof values[key] === "string") parts.push(`${key}=${JSON.stringify(values[key])}`)
  }
  return `{${parts.join(" ")}}`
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
    if (opener && parseDivAttributes(opener[2]!)) { depth += 1; continue }
    if (DIV_CLOSER.test(line)) {
      if (depth === 0) return index
      depth -= 1
    }
  }
  return -1
}
