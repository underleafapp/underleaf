import { NodeApi, type TElement, type TText } from "platejs"

/**
 * One hit: the block it is in (by path) and its UTF-16 range in that block's text. A hit in a picture's caption or an
 * equation's TeX (`field`) is in no editable text: Find shows it by its block and Replace leaves it.
 */
export interface FindMatch {
  path: number[]
  start: number
  end: number
  field?: "caption" | "math"
}

export interface FindPoint { path: number[]; offset: number }
export interface FindRange { anchor: FindPoint; focus: FindPoint }

/**
 * A block that holds text directly (with links, inline math, footnote marks or references among it): where a search
 * can match. Slate keeps a block's children all blocks or all text and inlines, so one text child decides it.
 */
export function isTextBlock(node: unknown): node is TElement {
  const element = node as TElement
  return Array.isArray(element?.children) && element.children.some((child) => typeof (child as TText).text === "string")
}

/**
 * `text` folded for matching (case unless `caseSensitive`, accents, compatibility forms such as ligatures and full-width
 * letters) and, for each folded UTF-16 unit, the index in `text` it came from.
 */
function fold(text: string, caseSensitive: boolean): { folded: string; from: number[] } {
  let folded = ""
  const from: number[] = []
  let index = 0
  for (const char of text) {
    let piece = char.normalize("NFKD").replace(/\p{M}+/gu, "")
    if (!caseSensitive) piece = piece.toLowerCase()
    for (let unit = 0; unit < piece.length; unit += 1) from.push(index)
    folded += piece
    index += char.length
  }
  from.push(index)
  return { folded, from }
}

/** Matches of `query` in one block's text, left to right and not overlapping (accents and case folded unless asked). */
export function matchesInText(text: string, query: string, caseSensitive: boolean): Array<[number, number]> {
  if (!query) return []
  const needle = fold(query, caseSensitive).folded
  if (!needle) return []
  const { folded, from } = fold(text, caseSensitive)
  const found: Array<[number, number]> = []
  for (let at = folded.indexOf(needle); at !== -1; at = folded.indexOf(needle, at + needle.length)) {
    const start = from[at]
    // The match ends after the whole source character its last folded unit came from.
    const lastSource = from[at + needle.length - 1]
    let end = from[at + needle.length]
    if (end === lastSource) end = lastSource + (text.codePointAt(lastSource)! > 0xffff ? 2 : 1)
    if (found.length > 0 && start < found[found.length - 1][1]) continue
    found.push([start, end])
  }
  return found
}

function captionText(node: TElement): string {
  const caption = (node as { caption?: unknown }).caption
  if (typeof caption === "string") return caption
  return Array.isArray(caption) ? caption.map((part) => NodeApi.string(part as TElement)).join("\n") : ""
}

/** Every match in the document, in reading order. */
export function findMatches(children: unknown[], query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return []
  const found: FindMatch[] = []
  const walk = (nodes: unknown[], parent: number[]) => {
    nodes.forEach((node, index) => {
      const path = [...parent, index]
      const element = node as TElement
      if (isTextBlock(node)) {
        for (const [start, end] of matchesInText(NodeApi.string(element), query, caseSensitive)) found.push({ path, start, end })
        element.children.forEach((child, at) => {
          const tex = (child as { texExpression?: unknown }).texExpression
          if (typeof tex === "string") for (const [start, end] of matchesInText(tex, query, caseSensitive)) found.push({ path: [...path, at], start, end, field: "math" })
        })
      } else if (Array.isArray(element?.children)) walk(element.children, path)
      if (!element || typeof element !== "object") return
      const tex = (element as { texExpression?: unknown }).texExpression
      if (element.type === "equation" && typeof tex === "string") {
        for (const [start, end] of matchesInText(tex, query, caseSensitive)) found.push({ path, start, end, field: "math" })
      }
      const caption = captionText(element)
      if (caption) for (const [start, end] of matchesInText(caption, query, caseSensitive)) found.push({ path, start, end, field: "caption" })
    })
  }
  walk(children, [])
  return found
}

function locate(block: TElement, blockPath: number[], offset: number, preferEnd: boolean): FindPoint | undefined {
  let remaining = offset
  for (const [leaf, relative] of NodeApi.texts(block)) {
    const length = (leaf as TText).text.length
    if (remaining < length || (preferEnd && remaining === length)) return { path: [...blockPath, ...relative], offset: remaining }
    remaining -= length
  }
  return undefined
}

/** The Slate range of a match inside its block (none for a match in a caption or an equation). */
export function matchRange(block: TElement, match: FindMatch): FindRange | undefined {
  if (match.field) return undefined
  const anchor = locate(block, match.path, match.start, false)
  const focus = locate(block, match.path, match.end, true)
  return anchor && focus ? { anchor, focus } : undefined
}
