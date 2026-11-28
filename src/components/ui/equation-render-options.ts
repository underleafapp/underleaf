import type { KatexOptions } from 'katex'

export function equationRenderOptions(displayMode: boolean): KatexOptions {
  return {
    displayMode, errorColor: '#cc0000', fleqn: false, leqno: false,
    macros: { '\\f': '#1f(#2)' }, output: 'htmlAndMathml',
    strict: 'warn', throwOnError: false, trust: false,
  }
}
