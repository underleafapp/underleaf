import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { unified } from 'unified'
import { SKIP, visit } from 'unist-util-visit'

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
const opaqueTypes = new Set(['code', 'inlineCode', 'math', 'inlineMath'])

/** Source offsets keep code and already-delimited math opaque to clipboard repairs. */
export function markdownOpaqueRanges(source: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  visit(parser.parse(source), node => {
    if (!opaqueTypes.has(node.type)) return
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (start !== undefined && end !== undefined) ranges.push({ start, end })
    return SKIP
  })
  return ranges.sort((a, b) => a.start - b.start)
}

export function mapMarkdownProse(source: string, transform: (text: string) => string): string {
  let result = ''
  let cursor = 0
  for (const { start, end } of markdownOpaqueRanges(source)) {
    result += transform(source.slice(cursor, start)) + source.slice(start, end)
    cursor = end
  }
  return result + transform(source.slice(cursor))
}

export function maskMarkdownCode(source: string): string {
  let result = ''
  let cursor = 0
  for (const { start, end } of markdownOpaqueRanges(source)) {
    result += source.slice(cursor, start) + source.slice(start, end).replace(/[^\r\n]/g, ' ')
    cursor = end
  }
  return result + source.slice(cursor)
}
