import { useMemo, useRef } from "react"
import { useStore } from "zustand"
import type { PlateEditor } from "platejs/react"
import { useStructureSelector } from "@/editor/document/structure"
import { blockPagesStore } from "./block-pages-store"

interface SectionHeading {
  id: string
  text: string
}

function textOf(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  const value = node as { text?: unknown; children?: unknown }
  if (typeof value.text === "string") return value.text
  return Array.isArray(value.children) ? value.children.map(textOf).join("") : ""
}

function sameHeadings(a: readonly SectionHeading[], b: readonly SectionHeading[]): boolean {
  return a.length === b.length && a.every((heading, index) => heading.id === b[index]!.id && heading.text === b[index]!.text)
}

/**
 * The running section a page shows in its header, as print sets it: every h1
 * sets `ul-section` (`string-set`), and `string(ul-section)` on a page is the
 * first h1 that starts on it, or else the last one before it.
 */
export function runningSections(headings: readonly SectionHeading[], pages: ReadonlyMap<string, number>, pageCount: number): Array<string | undefined> {
  const result: Array<string | undefined> = []
  let carried: string | undefined
  for (let page = 1; page <= pageCount; page += 1) {
    let first: string | undefined
    for (const heading of headings) {
      if (pages.get(heading.id) !== page) continue
      if (first === undefined) first = heading.text
      carried = heading.text
    }
    result.push(first ?? carried)
  }
  return result
}

/** The section text for each sheet (index 0 is the first sheet). */
export function useRunningSections(editor: PlateEditor, pageCount: number): Array<string | undefined> {
  const previous = useRef<SectionHeading[]>([])
  const headings = useStructureSelector((children) => {
    const next = children
      .filter((node) => node.type === "h1" && typeof node.id === "string")
      .map((node) => ({ id: node.id as string, text: textOf(node).trim() }))
    if (sameHeadings(previous.current, next)) return previous.current
    previous.current = next
    return next
  }, [])
  const pages = useStore(blockPagesStore(editor), (state) => state.pages)
  return useMemo(() => runningSections(headings, pages, pageCount), [headings, pages, pageCount])
}
