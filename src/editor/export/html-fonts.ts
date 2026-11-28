import { apiRequest } from '@/lib/api-client'
import { DEFAULT_FONT_FAMILY, FONT_CATALOG, resolveFontFamily, type FontFaceFiles } from '@/lib/fonts'
import type { Value } from 'platejs'

const defaultFiles: FontFaceFiles = {
  regular: '/fonts/lmroman10-regular.otf', bold: '/fonts/lmroman10-bold.otf',
  italic: '/fonts/lmroman10-italic.otf', boldItalic: '/fonts/lmroman10-bolditalic.otf',
}

/** Embed the selected bundled faces so a downloaded document works offline. */
export async function htmlFontCss(value?: Value, documentFont?: string): Promise<string> {
  const families = new Set([resolveFontFamily(documentFont) ?? DEFAULT_FONT_FAMILY])
  const visit = (nodes: unknown[]) => nodes.forEach(node => {
    if (!node || typeof node !== 'object') return
    const record = node as Record<string, unknown>
    if (typeof record.fontFamily === 'string') families.add(resolveFontFamily(record.fontFamily) ?? DEFAULT_FONT_FAMILY)
    if (Array.isArray(record.children)) visit(record.children)
  })
  if (value) visit(value)
  const css = await Promise.all([...families].map(async family => {
    const files = FONT_CATALOG.find(font => font.family === family)?.files ?? defaultFiles
    return (await Promise.all(Object.entries(files).map(async ([face, path]) => {
      let data: ArrayBuffer
      try { data = await apiRequest<ArrayBuffer>(path, { relative: true, responseType: 'arrayBuffer', timeoutMs: 20000 }) }
      catch { throw new Error(`Could not package the ${family} font. Please retry the export.`) }
      const bytes = new Uint8Array(data)
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      return `@font-face{font-family:"${family}";font-weight:${face === 'bold' || face === 'boldItalic' ? 700 : 400};font-style:${face === 'italic' || face === 'boldItalic' ? 'italic' : 'normal'};src:url(data:font/${path.endsWith('.otf') ? 'otf' : 'ttf'};base64,${btoa(binary)})}`
    }))).join('\n')
  }))
  return css.join('\n')
}
