export type MermaidTheme = "default" | "neutral" | "forest" | "dark"

export const MERMAID_THEME_OPTIONS: { id: MermaidTheme; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "neutral", label: "Neutral" },
  { id: "forest", label: "Forest" },
  { id: "dark", label: "Dark" },
]

export interface MermaidRenderResult {
  svg: string
  viewBox: { width: number; height: number } | null
}

export class MermaidRenderError extends Error {
  readonly diagramType?: string

  constructor(message: string, diagramType?: string) {
    super(message)
    this.name = "MermaidRenderError"
    this.diagramType = diagramType
  }
}

const VALID_THEMES = MERMAID_THEME_OPTIONS.map(({ id }) => id)

export function isMermaidTheme(value: unknown): value is MermaidTheme {
  return typeof value === "string" && (VALID_THEMES as string[]).includes(value)
}

type MermaidSvgModule = typeof import("@underleaf/document-export/mermaid-svg")

let rendererPromise: Promise<MermaidSvgModule> | null = null

// Pele is small, but only documents with diagrams need it, so it loads on first use.
function loadRenderer(): Promise<MermaidSvgModule> {
  if (!rendererPromise) {
    rendererPromise = import("@underleaf/document-export/mermaid-svg").catch((err) => {
      rendererPromise = null
      throw new MermaidRenderError(
        `Failed to load the diagram renderer: ${err instanceof Error ? err.message : String(err)}`
      )
    })
  }
  return rendererPromise
}

const VIEWBOX_RE = /\bviewBox\s*=\s*["']([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)["']/i

export function getSvgViewBox(svg: string): { width: number; height: number } | null {
  const match = VIEWBOX_RE.exec(svg)
  if (!match) return null
  const width = Number(match[3])
  const height = Number(match[4])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

const measuredFonts = new Set<string>()

/**
 * Pele lays a diagram out by the width of its words, so its font has to be loaded first: measured in a
 * stand-in font, the same diagram could wrap differently in the editor and in the PDF.
 */
async function loadDiagramFont(family: string, text: string, forgetTextWidths: () => void): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return
  const fonts = ["400", "700"].map((weight) => `${weight} 16px ${family}`)
  try {
    await Promise.all(fonts.map((font) => document.fonts.load(font, text)))
  } catch {
    // A font that can't be loaded is drawn in its stand-in too.
  }
  if (!measuredFonts.has(family)) {
    measuredFonts.add(family)
    forgetTextWidths()
  }
}

/**
 * Render a diagram. A diagram on the default theme takes the document's look
 * (`publishing`), the same one the CLI prints with; a named theme keeps its colors.
 */
export async function renderMermaid(source: string, theme?: unknown, publishing?: unknown, narrow = false): Promise<MermaidRenderResult> {
  const text = source.trim()
  if (!text) throw new MermaidRenderError("Diagram source is empty")
  const renderer = await loadRenderer()
  try {
    const look = publishing === undefined ? undefined : renderer.documentMermaidLook(publishing as Parameters<MermaidSvgModule["documentMermaidLook"]>[0])
    if (look?.fontFamily) await loadDiagramFont(look.fontFamily, text, renderer.forgetTextWidths)
    const { svg } = renderer.renderMermaidSvg(text, { theme: isMermaidTheme(theme) ? theme : "default", narrow, ...(look ? { look } : {}) })
    return { svg, viewBox: getSvgViewBox(svg) }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const diagramType = typeof (err as { type?: unknown })?.type === "string" ? (err as { type: string }).type : undefined
    throw new MermaidRenderError(message, diagramType)
  }
}

export function mermaidSvgToFile(svg: string, name = "diagram.svg"): File {
  return new File([svg], name, { type: "image/svg+xml" })
}
