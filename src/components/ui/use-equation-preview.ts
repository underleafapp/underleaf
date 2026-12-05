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
    void load().then(katex => {
      if (active && ref.current === target) katex.render(displayMode ? displayMathSource(expression) : expression, target, equationRenderOptions(displayMode))
    }).catch(() => { /* The source remains visible and editable. */ })
    return () => { active = false }
  }, [ref, expression, displayMode, load])
}
