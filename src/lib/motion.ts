import { useSyncExternalStore } from "react"

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

/** Shared motion values for product animations. Durations are expressed in seconds. */
export const motionTokens = {
  duration: {
    instant: 0,
    fast: 0.15,
    standard: 0.3,
    slow: 0.5,
  },
  easing: {
    inOut: "easeInOut" as const,
    out: [0.25, 0.46, 0.45, 0.94] as const,
    standard: [0.16, 1, 0.3, 1] as const,
  },
} as const

function subscribe(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {}

  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY)
  mediaQuery.addEventListener?.("change", onStoreChange)

  return () => mediaQuery.removeEventListener?.("change", onStoreChange)
}

function getSnapshot() {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches
}

function getServerSnapshot() {
  return false
}

/** Subscribe to the OS preference without reading browser globals during SSR. */
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
