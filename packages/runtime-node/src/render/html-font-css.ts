import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import {
  DEFAULT_FONT_FAMILY,
  FONT_CATALOG,
  resolveFontFamily,
  type FontFaceFiles,
} from "@underleaf/document-export/fonts"
import { themeFontFamilies } from "@underleaf/document-core/theme"
import { RuntimeError } from "../errors"

const DEFAULT_FILES: FontFaceFiles = {
  regular: "/fonts/lmroman10-regular.otf",
  bold: "/fonts/lmroman10-bold.otf",
  italic: "/fonts/lmroman10-italic.otf",
  boldItalic: "/fonts/lmroman10-bolditalic.otf",
}

function collectFontFamilies(document: UnderleafDocument): Set<string> {
  // Body, heading and code faces of the document's theme.
  const families = new Set(themeFontFamilies(document.publishing))
  const stack: unknown[] = [...document.content]
  while (stack.length > 0) {
    const value = stack.pop()
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue
    const node = value as Record<string, unknown>
    if (typeof node.fontFamily === "string") families.add(resolveFontFamily(node.fontFamily) ?? DEFAULT_FONT_FAMILY)
    if (Array.isArray(node.children)) stack.push(...node.children)
  }
  return families
}

function fontPath(fontDirectory: string, publicPath: string): string {
  const relative = publicPath.replace(/^\/fonts\//, "")
  if (!relative || relative.startsWith("/") || relative.split("/").includes("..")) {
    throw new RuntimeError("RENDER_FAILED", "The bundled font catalog contains an unsafe font path.")
  }
  return resolve(fontDirectory, relative)
}

function faceSettings(face: string): { weight: 400 | 700; style: "normal" | "italic" } {
  return {
    weight: face === "bold" || face === "boldItalic" ? 700 : 400,
    style: face === "italic" || face === "boldItalic" ? "italic" : "normal",
  }
}

/** Embed the same bundled font faces used by the browser's standalone HTML export. */
export async function buildHtmlFontCss(document: UnderleafDocument, fontDirectory: string): Promise<string> {
  const css: string[] = []
  for (const family of collectFontFamilies(document)) {
    const catalogFamily = FONT_CATALOG.find((item) => item.family === family)
    const files = catalogFamily?.files ?? DEFAULT_FILES
    for (const [face, publicPath] of Object.entries(files)) {
      try {
        const bytes = await readFile(fontPath(fontDirectory, publicPath))
        const format = publicPath.toLowerCase().endsWith(".otf") ? "otf" : "ttf"
        const settings = faceSettings(face)
        css.push(`@font-face{font-family:"${family}";font-weight:${settings.weight};font-style:${settings.style};src:url(data:font/${format};base64,${bytes.toString("base64")})}`)
      } catch (error) {
        throw new RuntimeError("RENDER_FAILED", `Could not load the bundled ${family} font face.`, { cause: error })
      }
    }
  }
  return css.join("\n")
}

const MATH_FONT = "/fonts/latinmodern-math.otf"
const MONO_FAMILY = "JetBrains Mono"

/** Document fonts plus the math and code faces the print stylesheet names. */
export async function buildPrintFontCss(document: UnderleafDocument, fontDirectory: string): Promise<string> {
  const css = [await buildHtmlFontCss(document, fontDirectory)]
  try {
    const bytes = await readFile(fontPath(fontDirectory, MATH_FONT))
    css.push(`@font-face{font-family:"Latin Modern Math";src:url(data:font/otf;base64,${bytes.toString("base64")})}`)
  } catch (error) {
    throw new RuntimeError("RENDER_FAILED", "Could not load the bundled math font.", { cause: error })
  }
  css.push(await katexFontCss(fontDirectory))
  const mono = FONT_CATALOG.find((item) => item.family === MONO_FAMILY)
  if (mono && !collectFontFamilies(document).has(MONO_FAMILY)) {
    for (const face of ["regular", "bold"] as const) {
      const publicPath = mono.files[face]
      const bytes = await readFile(fontPath(fontDirectory, publicPath)).catch(() => undefined)
      if (!bytes) continue
      const format = publicPath.toLowerCase().endsWith(".otf") ? "otf" : "ttf"
      css.push(`@font-face{font-family:"${MONO_FAMILY}";font-weight:${face === "bold" ? 700 : 400};src:url(data:font/${format};base64,${bytes.toString("base64")})}`)
    }
  }
  return css.join("\n")
}

let katexCss: Promise<string> | undefined

/** KaTeX's stylesheet with its woff2 faces inlined, from the bundled copy in `public/fonts/katex`. */
function katexFontCss(fontDirectory: string): Promise<string> {
  katexCss ??= (async () => {
    const source = await readFile(fontPath(fontDirectory, "/fonts/katex/katex.min.css"), "utf8")
    const names = [...new Set([...source.matchAll(/url\(fonts\/([A-Za-z0-9_-]+\.woff2)\)/g)].map((match) => match[1]))]
    const inlined = new Map<string, string>()
    for (const name of names) {
      inlined.set(name, (await readFile(fontPath(fontDirectory, `/fonts/katex/fonts/${name}`))).toString("base64"))
    }
    return source.replace(/url\(fonts\/([A-Za-z0-9_-]+\.woff2)\)/g, (_, name: string) => `url(data:font/woff2;base64,${inlined.get(name)})`)
  })().catch((error: unknown) => {
    katexCss = undefined
    throw new RuntimeError("RENDER_FAILED", "Could not load the bundled math fonts.", { cause: error })
  })
  return katexCss
}
