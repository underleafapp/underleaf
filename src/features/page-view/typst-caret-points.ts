import type { CaretMap, CaretPoint } from "@/features/typst/typst-carets"

/**
 * Converts between Slate points (a text leaf's path and offset) and the
 * engine's caret points (a text element's id and an offset into its whole
 * text). Pure functions over the editor's children, so they can be tested
 * without an editor.
 */

interface SlateNode {
  id?: unknown
  text?: unknown
  children?: SlateNode[]
}

export interface SlatePoint {
  path: number[]
  offset: number
}

function isText(node: SlateNode): boolean {
  return typeof node.text === "string"
}

function nodeAt(children: SlateNode[], path: number[]): SlateNode | undefined {
  let node: SlateNode | undefined
  let list: SlateNode[] | undefined = children
  for (const index of path) {
    node = list?.[index]
    list = node?.children
  }
  return node
}

/** Every text leaf under an element, in order, with its path. */
function leaves(node: SlateNode, path: number[], out: Array<{ path: number[]; length: number }> = []): Array<{ path: number[]; length: number }> {
  if (isText(node)) {
    out.push({ path, length: (node.text as string).length })
    return out
  }
  node.children?.forEach((child, index) => leaves(child, [...path, index], out))
  return out
}

function samePath(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** The path of the node with this id, searched depth first. */
export function pathOfId(children: SlateNode[], id: string): number[] | undefined {
  const search = (list: SlateNode[], prefix: number[]): number[] | undefined => {
    for (let index = 0; index < list.length; index++) {
      const node = list[index]!
      const path = [...prefix, index]
      if (node.id === id) return path
      if (node.children) {
        const found = search(node.children, path)
        if (found) return found
      }
    }
    return undefined
  }
  return search(children, [])
}

/** The innermost element around a Slate point that the engine set text for, and the offset into its text. */
export function toCaretPoint(children: SlateNode[], map: CaretMap, point: SlatePoint): CaretPoint | undefined {
  for (let depth = point.path.length - 1; depth >= 1; depth--) {
    const path = point.path.slice(0, depth)
    const element = nodeAt(children, path)
    if (!element || typeof element.id !== "string" || !map.has(element.id)) continue
    let offset = 0
    for (const leaf of leaves(element, path)) {
      if (samePath(leaf.path, point.path)) return { id: element.id, offset: offset + point.offset }
      offset += leaf.length
    }
    return undefined
  }
  return undefined
}

/**
 * The Slate point for an offset into an element's text. At the seam between two leaves the earlier
 * one wins, as Slate keeps a caret typed into the leaf it was in. `isVoid` keeps the caret out of
 * the empty text inside inline voids (inline math, citations).
 */
export function toSlatePoint(children: SlateNode[], caret: CaretPoint, isVoid: (path: number[]) => boolean = () => false): SlatePoint | undefined {
  const path = pathOfId(children, caret.id)
  if (!path) return undefined
  const element = nodeAt(children, path)!
  const all = leaves(element, path).filter((leaf) => !isVoid(leaf.path.slice(0, -1)))
  if (all.length === 0) return undefined
  let start = 0
  for (const leaf of all) {
    if (caret.offset <= start + leaf.length) return { path: leaf.path, offset: Math.max(0, caret.offset - start) }
    start += leaf.length
  }
  const last = all[all.length - 1]!
  return { path: last.path, offset: last.length }
}

/** Slate's path order: an ancestor compares equal to its descendants. */
function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
  return 0
}

/** The ids of the elements with caret lines that a range runs through, in document order. */
export function idsBetween(children: SlateNode[], map: CaretMap, from: number[], to: number[]): string[] {
  const out: string[] = []
  const visit = (list: SlateNode[], prefix: number[]) => {
    list.forEach((node, index) => {
      const path = [...prefix, index]
      if (compare(path, from) < 0 || compare(path, to) > 0) return
      if (typeof node.id === "string" && map.has(node.id)) out.push(node.id)
      if (node.children) visit(node.children, path)
    })
  }
  visit(children, [])
  return out
}

/** The word around an offset in an element's text (double click). */
export function wordAt(text: string, offset: number): [number, number] {
  const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}_'’-]/u.test(char)
  let start = offset
  let end = offset
  if (!isWord(text[offset]) && isWord(text[offset - 1])) start = end = offset - 1
  if (!isWord(text[start])) return [offset, Math.min(text.length, offset + 1)]
  while (start > 0 && isWord(text[start - 1])) start--
  while (end < text.length && isWord(text[end])) end++
  return [start, end]
}

/** An element's whole text, as the engine's offsets count it. */
export function elementText(children: SlateNode[], id: string): string {
  const path = pathOfId(children, id)
  if (!path) return ""
  const collect = (node: SlateNode): string => (isText(node) ? (node.text as string) : (node.children ?? []).map(collect).join(""))
  return collect(nodeAt(children, path)!)
}
