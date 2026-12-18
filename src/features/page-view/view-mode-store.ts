import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * How the editor shows the document: as pages (what prints) or continuous, one
 * long column with no page breaks, like a web page. A per-person view setting
 * kept across documents, never part of the document; PDFs always print pages.
 */
export type PageViewMode = "pages" | "continuous"

interface PageViewModeState {
  mode: PageViewMode
  setMode: (mode: PageViewMode) => void
}

/** `?view=continuous` (or `pages`) in the address picks the view for this window, as agents' links do. */
export function viewModeFromUrl(search: string): PageViewMode | undefined {
  const value = new URLSearchParams(search).get("view")
  return value === "continuous" || value === "pages" ? value : undefined
}

export const usePageViewMode = create<PageViewModeState>()(
  persist(
    (set) => ({
      mode: "pages",
      setMode: (mode) => set({ mode }),
    }),
    {
      name: "underleaf-page-view",
      // The address wins over the kept setting, for this window only: merged in on reading, never written back.
      merge: (persisted, current) => {
        const kept = (persisted as Partial<PageViewModeState> | undefined)?.mode
        const fromUrl = typeof window === "undefined" ? undefined : viewModeFromUrl(window.location.search)
        return { ...current, mode: fromUrl ?? (kept === "continuous" ? "continuous" : "pages") }
      },
      partialize: (state) => ({ mode: state.mode }),
    },
  ),
)
