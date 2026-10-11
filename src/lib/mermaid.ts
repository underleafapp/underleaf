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

type MermaidModule = typeof import("mermaid").default

let mermaidPromise: Promise<MermaidModule> | null = null

function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
      .then((mod) => mod.default)
      .catch((err) => {
        mermaidPromise = null
        throw new MermaidRenderError(
          `Failed to load the diagram renderer: ${err instanceof Error ? err.message : String(err)}`
        )
      })
  }
  return mermaidPromise
}

// mermaid's render() is internally serialized, but initialize() is not part of
// that queue. Serializing the whole initialize+render unit here guarantees no
// interleaving (e.g. a theme change mid-render) regardless of mermaid internals.
let renderChain: Promise<unknown> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = renderChain.then(task, task)
  renderChain = run.then(
    () => undefined,
    () => undefined
  )
  return run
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

// <foreignObject> embeds HTML that only browsers can render. Typst's SVG
// renderer (usvg) silently drops it, so diagrams whose labels still use it
// (e.g. venn) must be rasterized instead. Typst itself detects this exact
// markup: https://github.com/typst/typst/issues/1421
export function containsForeignObject(svg: string): boolean {
  return svg.toLowerCase().includes("<foreignobject")
}

let initializedTheme: MermaidTheme | null = null

async function ensureTheme(mermaid: MermaidModule, theme: MermaidTheme): Promise<void> {
  if (initializedTheme === theme) return
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme,
    // Render labels as native SVG <text> instead of HTML inside
    // <foreignObject>: browsers handle both, but Typst's SVG renderer (usvg)
    // drops foreignObject content, which made every label vanish from the PDF.
    htmlLabels: false,
    suppressErrorRendering: true,
  })
  initializedTheme = theme
}

export function renderMermaid(source: string, theme?: unknown): Promise<MermaidRenderResult> {
  const text = source.trim()
  const safeTheme = isMermaidTheme(theme) ? theme : "default"

  if (!text) {
    return Promise.reject(new MermaidRenderError("Diagram source is empty"))
  }

  return enqueue(async () => {
    const mermaid = await loadMermaid()
    const container = document.createElement('div')
    container.style.cssText = 'position:absolute;left:-100000px;top:0'
    document.body.append(container)
    try {
      await ensureTheme(mermaid, safeTheme)
      const id = `mermaid-${crypto.randomUUID().replace(/-/g, "")}`
      const { svg } = await mermaid.render(id, text, container)
      if (!svg || !svg.trim()) {
        throw new MermaidRenderError("Diagram renderer returned no SVG output")
      }
      return { svg, viewBox: getSvgViewBox(svg) }
    } catch (err) {
      if (err instanceof MermaidRenderError) throw err
      const message = err instanceof Error ? err.message : String(err)
      throw new MermaidRenderError(message)
    } finally {
      container.remove()
    }
  })
}

export function mermaidSvgToFile(svg: string, name = "diagram.svg"): File {
  return new File([svg], name, { type: "image/svg+xml" })
}

export interface SvgToPngOptions {
  /** Target width in px; height is derived from the SVG aspect ratio. */
  targetWidth?: number
  /** Fill the canvas white before drawing (avoids transparent→black in Word). */
  whiteBackground?: boolean
}

export async function svgToPngBlob(svg: string, opts: SvgToPngOptions = {}): Promise<Blob> {
  const viewBox = getSvgViewBox(svg)
  const targetWidth = opts.targetWidth && opts.targetWidth > 0 ? Math.floor(opts.targetWidth) : 2048
  const ratio = viewBox && viewBox.height > 0 ? viewBox.height / viewBox.width : 0.75
  const targetHeight = Math.max(1, Math.round(targetWidth * ratio))
  return rasterizeSvgToPng(svg, targetWidth, targetHeight, opts.whiteBackground ?? true)
}

async function rasterizeSvgToPng(
  svg: string,
  width: number,
  height: number,
  whiteBackground: boolean
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new MermaidRenderError("Failed to decode the rendered diagram"))
      img.src = url
    })

    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new MermaidRenderError("Canvas 2D context is unavailable")

    if (whiteBackground) {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(img, 0, 0, width, height)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob)
          else reject(new MermaidRenderError("Diagram PNG export produced no data"))
        },
        "image/png"
      )
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
