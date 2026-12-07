import { NodeApi, type TElement, type TText } from "platejs"

/** One hit: the text block it is in (by path) and its UTF-16 range in that block's text. */
export interface FindMatch {
  path: number[]
  start: number
  end: number
}

export interface FindPoint { path: number[]; offset: number }
export interface FindRange { anchor: FindPoint; focus: FindPoint }

/** A block that holds text directly: where a search can match (matches never span blocks). */
export function isTextBlock(node: unknown): node is TElement {
  const element = node as TElement
  return Array.isArray(element?.children) && element.children.length > 0 && element.children.every((child) => typeof (child as TText).text === "string")
}

/** Matches of `query` in one block's text, left to right and not overlapping. */
export function matchesInText(text: string, query: string, caseSensitive: boolean): Array<[number, number]> {
  if (!query) return []
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const found: Array<[number, number]> = []
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) found.push([at, at + needle.length])
  return found
}

/** Every match in the document, in reading order. */
export function findMatches(children: unknown[], query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return []
  const found: FindMatch[] = []
  const walk = (nodes: unknown[], parent: number[]) => {
    nodes.forEach((node, index) => {
      const path = [...parent, index]
      if (isTextBlock(node)) {
        for (const [start, end] of matchesInText(NodeApi.string(node), query, caseSensitive)) found.push({ path, start, end })
      } else if (Array.isArray((node as TElement)?.children)) walk((node as TElement).children, path)
    })
  }
  walk(children, [])
  return found
}

function locate(block: TElement, blockPath: number[], offset: number, preferEnd: boolean): FindPoint | undefined {
  let remaining = offset
  let index = 0
  for (const child of block.children) {
    const length = (child as TText).text.length
    if (remaining < length || (preferEnd && remaining === length)) return { path: [...blockPath, index], offset: remaining }
    remaining -= length
    index += 1
  }
  return undefined
}

/** The Slate range of a match inside its block. */
export function matchRange(block: TElement, match: FindMatch): FindRange | undefined {
  const anchor = locate(block, match.path, match.start, false)
  const focus = locate(block, match.path, match.end, true)
  return anchor && focus ? { anchor, focus } : undefined
}
