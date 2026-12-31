import { useSyncExternalStore } from "react"

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

function subscribe(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {}

  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY)
  mediaQuery.addEventListener?.("change", onStoreChange)

  return () => mediaQuery.removeEventListener?.("change", onStoreChange)
}

function getSnapshot() {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches
}

export function scrollBehavior(): ScrollBehavior {
  return getSnapshot() ? "instant" : "smooth"
}

function getServerSnapshot() {
  return false
}

/** Subscribe to the OS preference without reading browser globals during SSR. */
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
