import { createStore, type StoreApi } from "zustand/vanilla"

/**
 * Where the page view put each top-level block, for what shows page numbers
 * in the editor (the table of contents). The paginator (use-page-layout.ts)
 * writes the pages; the canvas writes how a page is labelled, from the same
 * rule print uses (`pageNumberLabel`).
 */
export interface BlockPages {
  /** 1-based physical page each top-level block starts on, by block id. */
  pages: ReadonlyMap<string, number>
  /** Number a physical page shows ("" before numbering starts). */
  label: (physical: number) => string
}

const stores = new WeakMap<object, StoreApi<BlockPages>>()

/** The store for one editor (one per editor, so a second editor on screen never reads the first one's pages). */
export function blockPagesStore(editor: object): StoreApi<BlockPages> {
  let store = stores.get(editor)
  if (!store) {
    store = createStore<BlockPages>(() => ({ pages: new Map(), label: (physical) => String(physical) }))
    stores.set(editor, store)
  }
  return store
}

function samePages(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  if (a.size !== b.size) return false
  for (const [id, page] of a) if (b.get(id) !== page) return false
  return true
}

export function setBlockPages(editor: object, pages: ReadonlyMap<string, number>): void {
  const store = blockPagesStore(editor)
  if (!samePages(store.getState().pages, pages)) store.setState({ pages })
}

export function setPageLabel(editor: object, label: (physical: number) => string): void {
  blockPagesStore(editor).setState({ label })
}

/** The label of the page a block starts on, or undefined before the page view has placed it. */
export function blockPageLabel(state: BlockPages, blockId: string): string | undefined {
  const page = state.pages.get(blockId)
  return page === undefined ? undefined : state.label(page)
}
