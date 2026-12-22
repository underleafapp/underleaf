import { create } from "zustand"
import { persist } from "zustand/middleware"

/** Steps the zoom buttons and shortcuts move between. */
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const
export const MIN_ZOOM = ZOOM_STEPS[0]
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1]

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

/** The next step above (`direction` 1) or below (-1) the zoom now shown. */
export function stepZoom(current: number, direction: 1 | -1): number {
  // A small tolerance so 0.899 (a fitted page) steps to 1, not to 0.9.
  if (direction > 0) return ZOOM_STEPS.find((step) => step > current + 0.005) ?? MAX_ZOOM
  return [...ZOOM_STEPS].reverse().find((step) => step < current - 0.005) ?? Math.min(current, MIN_ZOOM)
}

interface PageZoomState {
  /** Chosen scale of the page, or null to fit the page to the window (never above 100%). */
  zoom: number | null
  setZoom: (zoom: number | null) => void
  /** Scale of the text in the continuous view, whose lines wrap again to fit; null is actual size. */
  textZoom: number | null
  setTextZoom: (zoom: number | null) => void
}

/** The views' zoom, per-person settings kept across documents (never part of the document). */
export const usePageZoom = create<PageZoomState>()(
  persist(
    (set) => ({
      zoom: null,
      setZoom: (zoom) => set({ zoom: zoom === null ? null : clampZoom(zoom) }),
      textZoom: null,
      setTextZoom: (zoom) => set({ textZoom: zoom === null ? null : clampZoom(zoom) }),
    }),
    { name: "page-zoom" },
  ),
)

/** The zoom of the view on screen: the pages' (null fits the window) or the continuous view's (null is actual size). */
export function useViewZoom(continuous: boolean): [number | null, (zoom: number | null) => void] {
  const zoom = usePageZoom((state) => continuous ? state.textZoom : state.zoom)
  const setZoom = usePageZoom((state) => continuous ? state.setTextZoom : state.setZoom)
  return [zoom, setZoom]
}
