/** Sent on window to have the pages measured again from scratch. */
export const RELAYOUT_EVENT = "underleaf:relayout"

const MAX_PASSES = 4
/** How many frames in a row the layout may go on moving before it waits for the next change. */
const MAX_UNSETTLED_FRAMES = 30

/** The scheduler owns observers and frame limits. Each pass reports whether its
 * DOM writes can have changed the geometry needed by the next pass. */
export function schedulePageLayout(sheet: HTMLElement, pass: (state: LayoutState) => boolean, reset: () => void) {
  let frame = 0
  let disposed = false
  let observedRoot: HTMLElement | null = null
  const observed = new Set<Element>()
  const dirtyElements = new Set<Element>()
  // Each block's height when the layout last settled. A resize report that matches it is our own write (or the
  // report a fresh observe() makes at once) and is dropped; anything else (a diagram or chart that finished drawing,
  // an image that loaded, a block that grew in the same frame as a pass) lays the pages out again. Dropping the
  // first report outright lost a block that grew between a pass and that report, and the pages stayed stale.
  const settledHeights = new WeakMap<Element, number>()

  const state: LayoutState = {
    dirtyElements,
    forceMeasureAll: true,
    lastSheetWidth: -1,
    observe(root, outers) {
      if (observedRoot !== root) {
        observedRoot = root
        mutations.disconnect()
        mutations.observe(root, { childList: true })
      }
      // Observe only what is new: a fresh observe() reports at once, which would start another pass, forever.
      const present = new Set<Element>(outers)
      for (const element of observed) {
        if (!present.has(element)) {
          resizes.unobserve(element)
          observed.delete(element)
        }
      }
      for (const outer of outers) {
        if (!observed.has(outer)) {
          resizes.observe(outer)
          observed.add(outer)
        }
      }
    },
  }
  /** Frames in a row that ended with the layout still moving. */
  let unsettledFrames = 0
  const run = () => {
    frame = 0
    if (disposed) return
    // A block that grew since the layout settled but whose resize report is still to come (reports follow the frame's
    // callbacks) must be measured now: the heights kept below would make that report look like our own write.
    for (const element of observed) {
      const settled = settledHeights.get(element)
      if (settled !== undefined && Math.abs((element as HTMLElement).offsetHeight - settled) >= 1) dirtyElements.add(element)
    }
    // Opening splits can reflow lines within a block; a few passes settle it.
    let moving = true
    for (let count = 0; count < MAX_PASSES && moving; count += 1) moving = pass(state)
    for (const element of observed) settledHeights.set(element, (element as HTMLElement).offsetHeight)
    // Still moving after those passes: go on next frame instead of leaving the pages half laid out (the PDF of a
    // long document with many figures printed such a state, a chart over the top of a page). Bounded, in case a
    // layout ever swings between two states.
    unsettledFrames = moving ? unsettledFrames + 1 : 0
    if (moving && unsettledFrames < MAX_UNSETTLED_FRAMES) schedule()
  }
  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(run)
  }
  const resizes = new ResizeObserver((entries) => {
    let relevant = false
    for (const entry of entries) {
      if (entry.target === sheet) {
        if (state.lastSheetWidth < 0 || Math.abs(entry.contentRect.width - state.lastSheetWidth) >= 0.5) {
          state.forceMeasureAll = true
          relevant = true
        }
        continue
      }
      const settled = settledHeights.get(entry.target)
      const height = entry.borderBoxSize?.[0]?.blockSize ?? (entry.target as HTMLElement).offsetHeight
      if (settled !== undefined && Math.abs(height - settled) < 1) continue
      dirtyElements.add(entry.target)
      relevant = true
    }
    if (relevant) schedule()
  })
  resizes.observe(sheet)
  const mutations = new MutationObserver(() => schedule())
  schedule()
  void document.fonts?.ready.then(() => {
    if (disposed) return
    state.forceMeasureAll = true
    schedule()
  })
  // The print window asks for one more full measure before it prints (lib/print-ready.ts).
  // A fresh one starts over from the blocks' natural places, as a change of zoom does: a layout built up pass by pass
  // while a slow machine was still drawing could keep a gap measured before a block grew, and the PDF then put a block
  // on another page than the editor.
  const remeasure = (event: Event) => {
    if (event instanceof CustomEvent && (event.detail as { fresh?: boolean } | null)?.fresh) {
      reset()
    }
    state.forceMeasureAll = true
    // At once, not on the next frame: the print window must not see the blocks between clearing and placing them.
    if (frame) cancelAnimationFrame(frame)
    run()
  }
  window.addEventListener(RELAYOUT_EVENT, remeasure)

  return () => {
    disposed = true
    window.removeEventListener(RELAYOUT_EVENT, remeasure)
    if (frame) cancelAnimationFrame(frame)
    resizes.disconnect()
    mutations.disconnect()
    // Leave the DOM as the next effect expects to find it: nothing opened.
    reset()
  }
}

export interface LayoutState {
  dirtyElements: Set<Element>
  forceMeasureAll: boolean
  lastSheetWidth: number
  observe(root: HTMLElement, outers: HTMLElement[]): void
}
