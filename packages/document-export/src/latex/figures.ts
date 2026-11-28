import { commentText, escapeLatex } from "./escape"
import { LatexContext, isRec, type Rec } from "./context"
import { serializeInline } from "./inline"

const LATEX_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "pdf"])
/** The usable text width of an A4 page with normal margins, in CSS pixels; a stored pixel width is read against it. */
const REFERENCE_WIDTH_PX = 624

/** A caption as the editor stores it: a string, or a Plate fragment with inline math and references. */
export function captionLatex(ctx: LatexContext, caption: unknown, blockId: string | undefined, deferFootnotes?: string[]): string {
  if (typeof caption === "string") return escapeLatex(caption.trim(), { singleLine: true })
  if (!Array.isArray(caption)) return ""
  return serializeInline(ctx, caption, { singleLine: true, blockId, deferFootnotes }).trim()
}

export function hasCaption(caption: unknown): boolean {
  if (typeof caption === "string") return caption.trim() !== ""
  if (Array.isArray(caption)) return caption.some((node) => isRec(node) && (typeof node.type === "string" || (typeof node.text === "string" && node.text.trim() !== "") || hasCaption(node.children)))
  return false
}

function assetPath(ctx: LatexContext, nodeId: string, extension: string): string {
  const stem = nodeId.replace(/[^A-Za-z0-9_-]/g, "-").replace(/^-+|-+$/g, "") || "figure"
  let path = `figures/${stem}.${extension}`
  for (let suffix = 2; ctx.assets.some((asset) => asset.path === path && asset.nodeId !== nodeId); suffix += 1) path = `figures/${stem}-${suffix}.${extension}`
  const existing = ctx.assets.find((asset) => asset.nodeId === nodeId)
  if (existing) return existing.path
  ctx.assets.push({ nodeId, path })
  return path
}

function widthOption(width: unknown): string {
  let fraction: number | undefined
  if (typeof width === "number" && Number.isFinite(width) && width > 0) fraction = Math.min(1, width / REFERENCE_WIDTH_PX)
  else if (typeof width === "string") {
    const percent = /^(\d{1,3}(?:\.\d+)?)%$/.exec(width.trim())
    const pixels = /^(\d{1,4}(?:\.\d+)?)px$/.exec(width.trim())
    if (percent) fraction = Math.min(1, Number(percent[1]) / 100)
    else if (pixels) fraction = Math.min(1, Number(pixels[1]) / REFERENCE_WIDTH_PX)
  }
  if (fraction === undefined || fraction <= 0) return "width=\\linewidth"
  return `width=${Number(fraction.toFixed(2))}\\linewidth`
}

function alignCommand(align: unknown): string {
  return align === "left" || align === "start" ? "\\raggedright" : align === "right" || align === "end" ? "\\raggedleft" : "\\centering"
}

/** Image, chart, Mermaid diagram or drawing as a `figure`, when an image file exists for it. */
export function figureBlock(ctx: LatexContext, node: Rec): string {
  const id = typeof node.id === "string" ? node.id : undefined
  const type = String(node.type)
  const extension = id ? ctx.mediaByNode.get(id) : undefined
  const noun = type === "img" ? "Image" : type === "barchart" ? "Chart" : type === "mermaid" ? "Mermaid diagram" : "Drawing"
  if (!id || !extension) {
    const marker = ctx.omitted(`${noun} (no image file was available to export)`, id, "latex-figure-omitted")
    const source = type === "mermaid" && typeof node.source === "string" ? node.source.split(/\r?\n/).slice(0, 40).map((line) => `% ${commentText(line)}`) : []
    return [marker, ...source].join("\n")
  }
  if (!LATEX_IMAGE_EXTENSIONS.has(extension)) {
    ctx.warn("latex-image-format", `${noun} ${id} is a .${extension} file, which pdflatex cannot include; convert it to PNG, JPEG or PDF.`, id)
  }
  const path = assetPath(ctx, id, extension)
  ctx.use("graphicx")
  const caption = hasCaption(node.caption)
  const referenced = ctx.isReferenced(id)
  const picture = `\\includegraphics[${widthOption(node.width)},keepaspectratio]{${path}}`
  if (!caption && !referenced) return `\\begin{center}\n${picture}\n\\end{center}`
  const defer: string[] = []
  const text = captionLatex(ctx, node.caption, id, defer)
  const lines = ["\\begin{figure}[htbp]", alignCommand(node.align), picture, `\\caption{${text}}`]
  if (referenced) lines.push(`\\label{${ctx.label("fig", id)}}`)
  lines.push("\\end{figure}")
  return [...lines, ...deferredFootnotes(defer)].join("\n")
}

/** `\footnotemark` was written inside a float or cell; its text follows the block. The counter is wound back so each mark gets its own number. */
export function deferredFootnotes(texts: readonly string[]): string[] {
  if (texts.length === 0) return []
  return [`\\addtocounter{footnote}{-${texts.length}}`, ...texts.map((text) => `\\addtocounter{footnote}{1}\\footnotetext{${text}}`)]
}
