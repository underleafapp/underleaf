import { flushSync } from "react-dom"

/**
 * Layout motion for big UI movements: panels opening and closing, the
 * sidebar toggling, list reordering. Uses the View Transitions API, so the
 * browser animates snapshots on the compositor instead of re-laying out the
 * editor on every frame.
 *
 * The update always runs, synchronously. Motion is skipped when the browser
 * lacks support, the user prefers reduced motion, or the tab is hidden.
 * Elements opt in with `data-vt="<name>"`; their `view-transition-name` is
 * applied only while a transition runs (see `html.vt-layout` in index.css),
 * so names never leak into normal rendering.
 */
export type LayoutTransitionKind = "layout" | "reorder"

export interface LayoutTransitionOptions {
  kind?: LayoutTransitionKind
  /**
   * Which edge of the resizing main area stays put. "start" (left) when a
   * panel opens or closes on the right, "end" when it happens on the left.
   * The main area shows its final layout at once, anchored to that edge, so
   * text never stretches or ghosts while the panel slides.
   */
  anchor?: "start" | "end"
}

const TRANSITION_CLASSES = ["vt-layout", "vt-reorder", "vt-anchor-end"]

let running: { finished: Promise<void>; skipTransition: () => void } | null = null

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

function canAnimate(): boolean {
  if (typeof document === "undefined") return false
  if (typeof document.startViewTransition !== "function") return false
  if (document.visibilityState !== "visible") return false
  return !prefersReducedMotion()
}

export function withLayoutTransition(update: () => void, options: LayoutTransitionOptions = {}): void {
  const { kind = "layout", anchor = "start" } = options
  if (!canAnimate()) {
    update()
    return
  }

  // A second toggle mid-flight jumps the first one to its end state so rapid
  // shortcuts never queue up animations.
  running?.skipTransition()

  const root = document.documentElement
  root.classList.remove(...TRANSITION_CLASSES)
  root.classList.add(kind === "reorder" ? "vt-reorder" : "vt-layout")
  if (anchor === "end") root.classList.add("vt-anchor-end")

  let transition: ViewTransition
  try {
    transition = document.startViewTransition(() => {
      flushSync(update)
    })
  } catch {
    root.classList.remove(...TRANSITION_CLASSES)
    update()
    return
  }

  running = transition
  void transition.finished.finally(() => {
    // A skipped transition settles after its replacement started; only the
    // latest one clears the opt-in classes.
    if (running !== transition) return
    running = null
    root.classList.remove(...TRANSITION_CLASSES)
  })
}
