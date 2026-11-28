import { DEFAULT_FONT_FAMILY, FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { themeFontFamilies } from "@underleaf/document-core/theme"
import type { PublishingSettings } from "@underleaf/document-core/schema"

/** Font rules for a document, kept apart from the print renderer so the editor can load them without it. */

const LATIN_MODERN = {
  regular: "/fonts/lmroman10-regular.otf",
  bold: "/fonts/lmroman10-bold.otf",
  italic: "/fonts/lmroman10-italic.otf",
  boldItalic: "/fonts/lmroman10-bolditalic.otf",
}

function fontFamiliesIn(value: unknown, families: Set<string>): void {
  const stack: unknown[] = [value]
  while (stack.length > 0) {
    const node = stack.pop()
    if (Array.isArray(node)) { stack.push(...node); continue }
    if (!node || typeof node !== "object") continue
    const record = node as Record<string, unknown>
    if (typeof record.fontFamily === "string") families.add(resolveFontFamily(record.fontFamily) ?? DEFAULT_FONT_FAMILY)
    if (Array.isArray(record.children)) stack.push(record.children)
  }
}

/** `@font-face` rules pointing at the bundled files, for the families the document uses. */
export function printFontCss(value: unknown, publishing?: Partial<PublishingSettings>, origin = typeof location === "undefined" ? "" : location.origin): string {
  // Absolute URLs: Paged.js resolves stylesheet URLs against the frame's about:srcdoc address.
  const rules = [`@import url("${origin}/fonts/katex/katex.min.css");`, ...documentFontFaces(value, publishing, origin)]
  return rules.join("\n")
}

/** The `@font-face` rules alone. The editor's page view uses them too, so the sheet is set in the same files as the PDF. */
export function documentFontFaces(value: unknown, publishing?: Partial<PublishingSettings>, origin = typeof location === "undefined" ? "" : location.origin): string[] {
  const families = new Set([...themeFontFamilies(publishing), "JetBrains Mono"])
  fontFamiliesIn(value, families)
  const rules = [`@font-face{font-family:"Latin Modern Math";src:url("${origin}/fonts/latinmodern-math.otf")}`]
  for (const family of families) {
    const files = FONT_CATALOG.find((item) => item.family === family)?.files ?? (family === DEFAULT_FONT_FAMILY ? LATIN_MODERN : undefined)
    if (!files) continue
    for (const [face, path] of Object.entries(files)) {
      if (typeof path !== "string") continue
      const weight = face === "bold" || face === "boldItalic" ? 700 : 400
      const style = face === "italic" || face === "boldItalic" ? "italic" : "normal"
      rules.push(`@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};src:url("${origin}${path}")}`)
    }
  }
  return rules
}
