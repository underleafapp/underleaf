import { useEffect, type RefObject } from 'react'
import { equationRenderOptions } from './equation-render-options'
import { displayMathSource } from '@underleaf/document-export/print/math-source'
import type { KatexOptions } from 'katex'

interface EquationRenderer {
  render(expression: string, target: HTMLElement, options?: KatexOptions): void
}
const loadEquationRenderer = () => import('katex').then(module => module.default)

/** Load typesetting only for a visible equation, and ignore stale renders. */
export function useEquationPreview(
  ref: RefObject<HTMLElement | null>,
  expression: string,
  displayMode: boolean,
  load: () => Promise<EquationRenderer> = loadEquationRenderer,
) {
  useEffect(() => {
    const target = ref.current
    if (!target) return
    // Keep the source visible while the optional renderer loads or fails.
    target.textContent = expression
    if (!expression) return
    let active = true
    let stopFitting: (() => void) | undefined
    void load().then(katex => {
      if (!active || ref.current !== target) return
      katex.render(displayMode ? displayMathSource(expression) : expression, target, equationRenderOptions(displayMode))
      if (displayMode) stopFitting = keepWithinWidth(target)
    }).catch(() => { /* The source remains visible and editable. */ })
    return () => {
      active = false
      stopFitting?.()
    }
  }, [ref, expression, displayMode, load])
}

/**
 * A display equation wider than the text (a ten-column matrix) is scaled down to fit, as a figure is, rather than
 * cut off at the page's edge with a scroll bar the PDF can't scroll. Refits when the width changes.
 */
export function keepWithinWidth(target: HTMLElement): () => void {
  // Laying out a big matrix takes long (a 50 x 50 one, most of a second), so its natural width is measured
  // once, unscaled, and again only when the fonts arrive; a new width only sets a new scale from it.
  let natural = -1
  let fitted = -1
  // The text size the natural width was measured at: a larger document font makes the equation wider at the same room.
  let measuredAt = ''
  const fontSize = () => (typeof getComputedStyle === 'function' ? getComputedStyle(target).fontSize : '')
  const fit = (remeasure: boolean) => {
    const display = target.querySelector<HTMLElement>('.katex-display')
    if (!display) return
    if (remeasure || natural < 0) {
      display.style.zoom = ''
      natural = display.scrollWidth
      measuredAt = fontSize()
    }
    const room = target.clientWidth
    fitted = room
    const zoom = room > 0 && natural > room + 0.5 ? String(Math.floor((room / natural) * 1000) / 1000) : ''
    if (display.style.zoom !== zoom) display.style.zoom = zoom
  }
  // While fonts are still loading the width would change again: fit once they are in.
  let waiting = Boolean(document.fonts && document.fonts.status !== 'loaded')
  if (waiting) void document.fonts.ready.then(() => { waiting = false; fit(true) })
  else fit(true)
  if (typeof ResizeObserver === 'undefined') return () => {}
  // A new width refits; a new text size (which changes the height too) measures again. Scaling changes only the
  // height, at the same text size, so it never starts another round.
  const observer = new ResizeObserver(entries => {
    if (waiting) return
    if (fontSize() !== measuredAt) { fit(true); return }
    const next = entries[0]?.contentRect.width ?? 0
    if (Math.abs(next - fitted) < 0.5) return
    fit(false)
  })
  observer.observe(target)
  return () => observer.disconnect()
}
