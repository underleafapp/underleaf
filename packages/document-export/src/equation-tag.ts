/** Separate a display tag before sending TeX to the math-only converter. */
export function splitEquationTag(source: string): { source: string; tag?: string; bare?: boolean } {
  const match = /\\tag(\*)?\s*\{/.exec(source)
  if (!match) return { source }
  const start = match.index + match[0].length
  let depth = 1
  let end = start
  for (; end < source.length && depth; end++) {
    if (source[end] === '\\') { end++; continue }
    if (source[end] === '{') depth++
    if (source[end] === '}') depth--
  }
  if (depth) return { source }
  return { source: source.slice(0, match.index) + source.slice(end), tag: source.slice(start, end - 1), bare: !!match[1] }
}
