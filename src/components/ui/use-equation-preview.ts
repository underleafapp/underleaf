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
  let width = -1
  const fit = () => {
    const display = target.querySelector<HTMLElement>('.katex-display')
    if (!display) return
    display.style.zoom = ''
    const room = display.clientWidth
    const natural = display.scrollWidth
    if (room > 0 && natural > room + 0.5) display.style.zoom = String(Math.floor((room / natural) * 1000) / 1000)
  }
  fit()
  void document.fonts?.ready.then(fit)
  if (typeof ResizeObserver === 'undefined') return () => {}
  // Only a new width refits: scaling changes the height, which must not start another round.
  const observer = new ResizeObserver(entries => {
    const next = entries[0]?.contentRect.width ?? 0
    if (Math.abs(next - width) < 0.5) return
    width = next
    fit()
  })
  observer.observe(target)
  return () => observer.disconnect()
}
