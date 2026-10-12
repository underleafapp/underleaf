import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import {
  DEFAULT_FONT_FAMILY,
  FONT_CATALOG,
  resolveFontFamily,
  type FontFaceFiles,
} from "@underleaf/document-export/fonts"
import { RuntimeError } from "../errors"

const DEFAULT_FILES: FontFaceFiles = {
  regular: "/fonts/lmroman10-regular.otf",
  bold: "/fonts/lmroman10-bold.otf",
  italic: "/fonts/lmroman10-italic.otf",
  boldItalic: "/fonts/lmroman10-bolditalic.otf",
}

function collectFontFamilies(document: UnderleafDocument): Set<string> {
  const families = new Set([resolveFontFamily(document.publishing.fontFamily) ?? DEFAULT_FONT_FAMILY])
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
