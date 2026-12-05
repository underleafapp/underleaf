import type { KatexOptions } from 'katex'
import { KATEX_MACROS } from '@underleaf/document-export/print/math-source'

/** The options print typesets with (print-elements.tsx), so the page matches the PDF. */
export function equationRenderOptions(displayMode: boolean): KatexOptions {
  return {
    displayMode, errorColor: '#cc0000', fleqn: false, leqno: false,
    macros: { ...KATEX_MACROS }, output: 'htmlAndMathml',
    strict: 'ignore', throwOnError: false, trust: false,
  }
}
