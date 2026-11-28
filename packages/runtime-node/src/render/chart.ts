import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas"
import { resolve } from "node:path"
import { FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { normalizeChartData } from "@underleaf/document-export/chart-model"
import type { ResolvedTheme } from "@underleaf/document-core/theme"
import { chartHasData, chartThemeOf, renderChartSvg } from "@underleaf/document-export/chart-svg"
import { RuntimeError } from "../errors"

const registeredFonts = new Set<string>()

function registerFont(fontDirectory: string, familyName: string): void {
  const family = FONT_CATALOG.find((item) => item.family === familyName)
  if (!family) throw new RuntimeError("CAPABILITY_UNAVAILABLE", `Chart font ${familyName} is not in the pinned font catalog.`)
  const path = resolve(fontDirectory, family.files.regular.replace(/^\/fonts\//, ""))
  const key = `${path}\0${familyName}`
  if (registeredFonts.has(key)) return
  if (!GlobalFonts.registerFromPath(path, familyName)) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", `The pinned chart font ${familyName} could not be loaded.`)
  }
  registeredFonts.add(key)
}

const SCALE = 2

/** Rasterize the shared chart SVG, so DOCX and HTML exports match the editor and the PDF. */
export async function renderChartPng(
  element: Record<string, unknown>,
  fontDirectory: string,
  requestedFontFamily?: string,
  theme?: ResolvedTheme,
): Promise<Uint8Array | undefined> {
  const chart = normalizeChartData(element)
  if (!chartHasData(chart)) return undefined
  const fontFamily = resolveFontFamily(requestedFontFamily) ?? resolveFontFamily("source-serif-4")
  if (!fontFamily) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The pinned chart font could not be resolved.")
  registerFont(fontDirectory, fontFamily)
  const { svg, width, height } = renderChartSvg(element, { fontFamily, ...(theme ? { theme: chartThemeOf(theme) } : {}) })
  // Size the SVG itself up so it is rasterized at full resolution, not upscaled.
  const image = await loadImage(Buffer.from(svg.replace(`width="${width}" height="${height}"`, `width="${width * SCALE}" height="${height * SCALE}"`)))
  const canvas = createCanvas(width * SCALE, height * SCALE)
  const context = canvas.getContext("2d")
  context.fillStyle = theme?.bg ?? "#ffffff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const bytes = Uint8Array.from(canvas.toBuffer("image/png"))
  canvas.width = 0
  canvas.height = 0
  return bytes
}
