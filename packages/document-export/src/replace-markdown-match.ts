import { PANDOC_INFO_ATTRIBUTES } from "./underleaf-md-preprocess"
/**
 * Find text in the compact Markdown the way an agent remembers it, not byte for byte.
 *
 * Agents search for what they wrote or read: chart JSON with their own spacing, a theorem body
 * without the `{#id}` the serializer added after it, a table row with different padding. So:
 * - whitespace runs in `find` match any whitespace (one or more between two word characters,
 *   zero or more elsewhere), and JSON punctuation may have whitespace around it;
 * - block IDs (`{#id}`) in the source are skipped, unless `find` names an ID itself.
 * A replacement keeps every skipped ID whose text before it is unchanged in `replace`, so
 * references to those blocks keep resolving.
 */

/** `{#id}` after a block, or ` #id` inside a div's attributes (`::: {.proof #md-1}`). */
const ID_ANNOTATION = /[ \t]*\{#[^\s{}]+\}|(?<=\{\.[A-Za-z][\w-]*)[ \t]+#[^\s{}"]+/g
const WORD = /[\p{L}\p{N}_]/u
const LOOSE = new Set([..."[]{},:"])
const SUPPLEMENT_BEFORE_REF = /(^|[\s(])(?:figures?|figs?\.|tables?|tabs?\.|sections?|secs?\.|§|equations?|eqs?\.|eqns?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|corollar(?:y|ies)|propositions?|props?\.|remarks?|examples?|appendix|appendices|algorithms?|alg\.)[ \t\u00a0~]+(?=@[A-Za-z])/giu
const TYPED_QED = /[ \t]*(?:∎|□|■|◻|◼|\(QED\)|Q\.E\.D\.|QED\.?)[ \t]*(?=\n|$)/gu
const ESCAPABLE = new Set([..."\\`*_{}[]()#+-.!|<>~$@^"])

export interface MarkdownMatch { start: number; end: number; ids: Array<{ offset: number; text: string }> }

function escape(char: string): string {
  return /[.*+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char
}

/** A regex for `find` that tolerates whitespace differences. */
function pattern(find: string): RegExp {
  const chars = [...find.trim()]
  let source = ""
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!
    if (/\s/.test(char)) {
      let end = index
      while (end + 1 < chars.length && /\s/.test(chars[end + 1]!)) end += 1
      const before = chars[index - 1] ?? "", after = chars[end + 1] ?? ""
      // A Markdown hard break is two spaces or a backslash before the newline: either matches.
      source += WORD.test(before) && WORD.test(after) ? "(?:\\s|\\\\(?=\\n))+" : "(?:\\s|\\\\(?=\\n))*"
      index = end
      continue
    }
    const previous = chars[index - 1]
    if (previous !== undefined && !/\s/.test(previous) && (LOOSE.has(char) || LOOSE.has(previous))) source += "\\s*"
    // The serializer escapes Markdown punctuation in text (`\$120k`, `\*`); agents write it bare.
    if (ESCAPABLE.has(char) && previous !== "\\") source += "(?:\\\\)?"
    source += escape(char)
  }
  return new RegExp(source, "gu")
}

/** Matches of `find` in `source`, in original coordinates, with the IDs skipped inside each. */
export function findInMarkdown(source: string, find: string): MarkdownMatch[] {
  if (!find.trim()) return []
  // Agents search for the pandoc form they wrote (`{#fig-a caption="x"}`); the document prints `{#fig-a} caption="x"`.
  find = find.replace(new RegExp(PANDOC_INFO_ATTRIBUTES.source, "g"), (_all, id: string, rest: string) => `{#${id}} ${rest.trim()}`)
  // Writes drop what agents type by habit ("Figure @fig-a" prints "Figure Figure 1"; a proof's "∎" prints twice),
  // so the document never holds it: drop it from what they search for too.
  find = find.replace(SUPPLEMENT_BEFORE_REF, "$1").replace(TYPED_QED, "")
  const keepIds = /\{#|\{\.[A-Za-z][\w-]*[^}\n]*#/.test(find)
  // Strip ID annotations, remembering where each stripped character came from.
  let stripped = ""
  const origin: number[] = []
  const removed: Array<{ at: number; text: string }> = []
  let cursor = 0
  const strip = keepIds ? [] : [...source.matchAll(ID_ANNOTATION)]
  for (const match of strip) {
    for (let index = cursor; index < match.index!; index += 1) { stripped += source[index]; origin.push(index) }
    removed.push({ at: stripped.length, text: match[0].trim() })
    cursor = match.index! + match[0].length
  }
  for (let index = cursor; index < source.length; index += 1) { stripped += source[index]; origin.push(index) }
  origin.push(source.length)

  const matches: MarkdownMatch[] = []
  for (const match of stripped.matchAll(pattern(find))) {
    if (!match[0]) continue
    const from = match.index!, to = from + match[0].length
    matches.push({
      start: origin[from]!,
      end: origin[to - 1]! + 1,
      // An ID right after the match is outside it: the source keeps it where it is.
      ids: removed.filter((item) => item.at > from && item.at < to).map((item) => ({ offset: item.at - from, text: item.text })),
    })
  }
  return matches
}

const squash = (text: string) => text.replace(/\s+/g, "")

/** The replacement text with each skipped `{#id}` put back after the unchanged text that preceded it. */
export function withKeptIds(matched: string, replace: string, ids: MarkdownMatch["ids"]): string {
  if (!ids.length) return replace
  const strippedMatch = matched.replace(ID_ANNOTATION, "")
  let result = replace
  // Insert from the last ID backwards so earlier positions stay valid.
  for (const id of [...ids].sort((a, b) => b.offset - a.offset)) {
    const before = squash(strippedMatch.slice(0, id.offset))
    let consumed = 0, at = -1
    for (let index = 0; index <= result.length; index += 1) {
      if (consumed === before.length) { at = index; break }
      const char = result[index]
      if (char === undefined) break
      if (/\s/.test(char)) continue
      if (char !== before[consumed]) break
      consumed += 1
    }
    // Only keep an ID when the text in front of it survived the replacement unchanged.
    if (at >= 0 && !result.includes(id.text)) result = `${result.slice(0, at).replace(/[ \t]+$/, "")} ${id.text}${result.slice(at)}`
  }
  return result
}
