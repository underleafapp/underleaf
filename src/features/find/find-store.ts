import { create } from "zustand"
import type { PlateEditor } from "platejs/react"
import { findMatches, type FindMatch } from "./find-matches"

interface FindState {
  open: boolean
  replacing: boolean
  query: string
  replacement: string
  caseSensitive: boolean
  /** Exact words (the default), or by meaning: the chosen agent reads the document and lists passages about the query. */
  mode: "text" | "meaning"
  /** Index of the match the bar is on. */
  current: number
  /** Bumped by `focusRequest` so a second Cmd+F refocuses the field. */
  focusTick: number
  show(replacing?: boolean): void
  close(): void
  setQuery(query: string): void
  setReplacement(replacement: string): void
  toggleCase(): void
  toggleReplacing(): void
  setMode(mode: "text" | "meaning"): void
  setCurrent(index: number): void
  /** Moves to the next (1) or previous (-1) match; the bar wraps it to the count. */
  step(direction: 1 | -1, total: number): void
}

export const useFindStore = create<FindState>((set) => ({
  open: false,
  replacing: false,
  query: "",
  replacement: "",
  caseSensitive: false,
  mode: "text",
  current: 0,
  focusTick: 0,
  show: (replacing) => set((state) => ({ open: true, replacing: replacing ?? state.replacing, focusTick: state.focusTick + 1 })),
  close: () => set({ open: false }),
  setQuery: (query) => set({ query, current: 0 }),
  setReplacement: (replacement) => set({ replacement }),
  toggleCase: () => set((state) => ({ caseSensitive: !state.caseSensitive, current: 0 })),
  setMode: (mode) => set({ mode, current: 0 }),
  toggleReplacing: () => set((state) => ({ replacing: !state.replacing })),
  setCurrent: (current) => set({ current }),
  step: (direction, total) => set((state) => (total === 0 ? state : { current: (Math.min(state.current, total - 1) + direction + total) % total })),
}))

const cache = new WeakMap<object, { query: string; caseSensitive: boolean; matches: FindMatch[]; byBlock: Map<string, number[]> }>()

function lookup(editor: PlateEditor): { matches: FindMatch[]; byBlock: Map<string, number[]> } | null {
  const { open, query, caseSensitive, mode } = useFindStore.getState()
  if (!open || !query || mode === "meaning") return null
  const key = editor.children as unknown as object
  const hit = cache.get(key)
  if (hit && hit.query === query && hit.caseSensitive === caseSensitive) return hit
  const matches = findMatches(editor.children as unknown[], query, caseSensitive)
  const byBlock = new Map<string, number[]>()
  matches.forEach((match, index) => {
    const block = match.path.join(",")
    const list = byBlock.get(block)
    if (list) list.push(index)
    else byBlock.set(block, [index])
  })
  const entry = { query, caseSensitive, matches, byBlock }
  cache.set(key, entry)
  return entry
}

/**
 * The positions (in `currentMatches`) of the matches in the text block at `path`. Decorating asks this
 * for every block, so it is a lookup: scanning every match for each block took a quarter of a second
 * a letter in a long document.
 */
export function matchesInBlock(editor: PlateEditor, path: number[]): number[] {
  return lookup(editor)?.byBlock.get(path.join(",")) ?? []
}

/** The matches for what the bar holds now; none while it is closed. Cached per document value. */
export function currentMatches(editor: PlateEditor): FindMatch[] {
  return lookup(editor)?.matches ?? []
}
