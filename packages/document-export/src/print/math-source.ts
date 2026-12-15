/** KaTeX settings shared by the editor and print, so an equation typesets the same in both. */

/** Macros both renderers define (`\f{f}{x}` → f(x)). */
export const KATEX_MACROS: Readonly<Record<string, string>> = { "\\f": "#1f(#2)" }

/**
 * Display math without `\tag{…}`: the tag is shown as the equation's number instead, beside it. The block
 * carries the one number, so environments that number their own rows (align, gather, equation, alignat)
 * are typeset as their starred forms; otherwise the PDF shows each row's number and the block's.
 */
export function displayMathSource(expression: string): string {
  return expression
    .replace(/\\tag\*?\s*\{[^{}]*\}/g, "")
    .replace(/\\(begin|end)\s*\{(align|gather|equation|alignat)\}/g, "\\$1{$2*}")
}
