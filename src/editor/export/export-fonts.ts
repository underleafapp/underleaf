import type { PublishingSettings } from "@underleaf/document-core/schema"
import { resolveTheme } from "@underleaf/document-core/theme"
import { DEFAULT_FONT_FAMILY, FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { readDocumentFont } from "@/lib/asset-service"

const LATIN_MODERN = {
  regular: "/fonts/lmroman10-regular.otf",
  bold: "/fonts/lmroman10-bold.otf",
  italic: "/fonts/lmroman10-italic.otf",
  boldItalic: "/fonts/lmroman10-bolditalic.otf",
}

const MATH_FONT_PATH = "/fonts/latinmodern-math.otf"

interface FontUsage {
  families: Set<string>
  needsMono: boolean
  needsMath: boolean
}

function scanDocumentFonts(value: unknown, publishing?: Partial<PublishingSettings>): FontUsage {
  const theme = resolveTheme(publishing)
  const families = new Set<string>([theme.bodyFamily, theme.headingFamily])
  let needsMono = false
  let needsMath = false
  const stack: unknown[] = [value]
  while (stack.length > 0) {
    const node = stack.pop()
    if (Array.isArray(node)) { stack.push(...node); continue }
    if (!node || typeof node !== "object") continue
    const record = node as Record<string, unknown>
    if (typeof record.fontFamily === "string") {
      const resolved = resolveFontFamily(record.fontFamily)
      if (resolved) families.add(resolved)
    }
    const type = record.type
    if (type === "code_block" || type === "terminal") needsMono = true
    if (record.code === true || record.kbd === true) needsMono = true
    if (type === "equation" || type === "inline_equation") needsMath = true
    if (Array.isArray(record.children)) stack.push(record.children)
  }
  if (needsMono) families.add(theme.monoFamily)
  return { families, needsMono, needsMath }
}

function formatForMime(mime: string): string {
  if (mime === "font/woff2") return "woff2"
  if (mime === "font/woff") return "woff"
  if (mime === "font/otf") return "opentype"
  return "truetype"
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ""
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

interface FontFaceSpec {
  family: string
  weight?: number
  style?: "normal" | "italic"
  path: string
}

/**
 * Generates self-contained base64 `@font-face` rules for only the font faces
 * used in the document. Fonts that cannot be read are skipped gracefully so
 * exports never fail offline or in tests.
 */
export async function embedDocumentFonts(value: unknown, publishing?: Partial<PublishingSettings>): Promise<string> {
  const { families, needsMath } = scanDocumentFonts(value, publishing)
  const specs: FontFaceSpec[] = []
  if (needsMath) specs.push({ family: "Latin Modern Math", path: MATH_FONT_PATH })
  for (const family of families) {
    const files = FONT_CATALOG.find((item) => item.family === family)?.files
      ?? (family === DEFAULT_FONT_FAMILY ? LATIN_MODERN : undefined)
    if (!files) continue
    for (const [face, path] of Object.entries(files)) {
      if (typeof path !== "string") continue
      specs.push({
        family,
        weight: face === "bold" || face === "boldItalic" ? 700 : 400,
        style: face === "italic" || face === "boldItalic" ? "italic" : "normal",
        path,
      })
    }
  }
  const rules = await Promise.all(specs.map(async (spec) => {
    try {
      const loaded = await readDocumentFont(spec.path)
      if (!loaded) return null
      const base64 = arrayBufferToBase64(loaded.data)
      const weight = spec.weight ? `font-weight:${spec.weight};` : ""
      const style = spec.style ? `font-style:${spec.style};` : ""
      const fmt = formatForMime(loaded.mime)
      return `@font-face{font-family:"${spec.family}";${weight}${style}font-display:swap;src:url("data:${loaded.mime};base64,${base64}") format("${fmt}");}`
    } catch {
      return null
    }
  }))
  return rules.filter((rule): rule is string => rule !== null).join("\n")
}
