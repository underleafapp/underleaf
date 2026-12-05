/** KaTeX settings shared by the editor and print, so an equation typesets the same in both. */

/** Macros both renderers define (`\f{f}{x}` → f(x)). */
export const KATEX_MACROS: Readonly<Record<string, string>> = { "\\f": "#1f(#2)" }

/** Display math without `\tag{…}`: the tag is shown as the equation's number instead, beside it. */
export function displayMathSource(expression: string): string {
  return expression.replace(/\\tag\*?\s*\{[^{}]*\}/g, "")
}
