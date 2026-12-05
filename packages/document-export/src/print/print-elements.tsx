import katex from "katex"
import { KATEX_MACROS, displayMathSource } from "./math-source"
import type { TImageElement } from "platejs"
import { SlateElement, type SlateElementProps } from "platejs/static"
import type { CSSProperties, ReactNode } from "react"
import { mediaCaptionText } from "../media-caption"
import { normalizeChartData } from "../chart-model"
import { chartHasData, chartThemeOf, renderChartSvg } from "../chart-svg"
import { renderPlotSvg } from "../function-plot-svg"
import { resolveTheme } from "@underleaf/document-core/theme"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "../fonts"
import { printContextOf } from "./print-context"
import { columnFlexStyle } from "../column-layout"

/**
 * Print versions of the blocks whose screen/HTML form does not suit a page:
 * numbered figure, table and equation captions, no interactive <details>,
 * and math typeset as MathML for an OpenType math font.
 */

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function nodeId(props: SlateElementProps): string {
  return text((props.element as Record<string, unknown>).id)
}

/** "Figure 2" when the numbering pass numbers this node, as the PDF always did. */
function numberLabel(props: SlateElementProps): string | undefined {
  const target = printContextOf(props.editor)?.numbering.byId.get(nodeId(props))
  return target && !target.provisional && target.label ? target.label : undefined
}

function Caption({ label, caption }: { label?: string; caption: unknown }) {
  const plain = mediaCaptionText(caption)
  if (!plain && !label) return null
  return <figcaption>{label ? <span className="ul-caption-label">{label}{plain ? ": " : ""}</span> : null}<CaptionContent caption={caption} /></figcaption>
}

function generatedMediaUrl(element: Record<string, unknown>): string | undefined {
  const value = element.renderedMediaUrl
  return typeof value === "string" && value.startsWith("data:image/") ? value : undefined
}

/** Width as the editor stores it: pixels, or a share of the column such as "60%". */
function cssWidth(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return `${Math.round(value)}px`
  if (typeof value === "string" && /^\d{1,3}(?:\.\d+)?%$/.test(value.trim())) return value.trim()
  if (typeof value === "string" && /^\d{1,4}(?:\.\d+)?px$/.test(value.trim())) return value.trim()
  return undefined
}

function alignment(value: unknown): "left" | "right" | "center" {
  return value === "left" || value === "start" ? "left" : value === "right" || value === "end" ? "right" : "center"
}

/** A figure's width and alignment as the editor's resizable media draw them: full width unless resized. */
function figureStyle(element: Record<string, unknown>): CSSProperties | undefined {
  const width = cssWidth(element.width)
  const align = alignment(element.align)
  const margin = align === "left" ? "1em auto 1em 0" : align === "right" ? "1em 0 1em auto" : undefined
  return width || margin ? { ...(width ? { width } : {}), ...(margin ? { margin } : {}) } : undefined
}

/**
 * A rendered diagram is drawn inline, not through <img>, so its text uses the
 * document's loaded fonts. The SVG came from our own Mermaid pass; scripts and
 * event handlers are dropped anyway.
 */
function inlineDiagramSvg(url: string): string | undefined {
  const match = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)$/.exec(url)
  if (!match) return undefined
  let svg: string
  try { svg = new TextDecoder().decode(Uint8Array.from(atob(match[1]!), (char) => char.charCodeAt(0))) } catch { return undefined }
  if (!/^\s*<svg\b/.test(svg)) return undefined
  return svg.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
}

function PrintFigure({ props, fallback, alt }: { props: SlateElementProps; fallback: ReactNode; alt: string }) {
  const element = props.element as Record<string, unknown>
  const source = generatedMediaUrl(element)
  const inlineSvg = alt === "Diagram" && source ? inlineDiagramSvg(source) : undefined
  const width = cssWidth(element.width)
  return (
    <SlateElement {...props}>
      <figure style={figureStyle(element)}>
        {inlineSvg ? <div className={width ? "ul-diagram ul-diagram-sized" : "ul-diagram"} role="img" aria-label={alt} dangerouslySetInnerHTML={{ __html: inlineSvg }} /> : source ? <img src={source} alt={alt} style={{ width: width ? "100%" : undefined }} /> : fallback}
        <Caption label={numberLabel(props)} caption={element.caption} />
      </figure>
      {props.children}
    </SlateElement>
  )
}

export function PrintMermaidElement(props: SlateElementProps) {
  const source = text((props.element as Record<string, unknown>).source)
  return <PrintFigure props={props} alt="Diagram" fallback={<pre><code>{source || "Empty diagram"}</code></pre>} />
}

export function PrintDrawingElement(props: SlateElementProps) {
  return <PrintFigure props={props} alt="Drawing" fallback={null} />
}

/** The document's body face (theme token or legacy setting, as the page's text uses) and chart colors. */
function figureLook(props: SlateElementProps) {
  const theme = resolveTheme(printContextOf(props.editor)?.publishing)
  return { fontFamily: resolveFontFamily(theme.bodyFamily) ?? DEFAULT_FONT_FAMILY, theme: chartThemeOf(theme) }
}

/** Charts are drawn as inline vector SVG in the document's font, never rasterized. */
export function PrintChartElement(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const model = normalizeChartData(element)
  const { fontFamily, theme } = figureLook(props)
  const chart = chartHasData(model) ? renderChartSvg(element, { fontFamily, theme }) : undefined
  return (
    <SlateElement {...props}>
      <figure className="ul-chart" style={figureStyle(element)}>
        {chart ? <div className="ul-chart-svg" dangerouslySetInnerHTML={{ __html: chart.svg }} /> : <p>No chart data.</p>}
        <Caption label={numberLabel(props)} caption={element.caption} />
      </figure>
      {props.children}
    </SlateElement>
  )
}

/** Graphs print as inline vector SVG in the document's font and colors, like charts. */
export function PrintPlotElement(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const { fontFamily, theme } = figureLook(props)
  const plot = renderPlotSvg(element, { fontFamily, theme })
  return (
    <SlateElement {...props}>
      <figure className="ul-chart" style={figureStyle(element)}>
        <div className="ul-chart-svg" dangerouslySetInnerHTML={{ __html: plot.svg }} />
        <Caption label={numberLabel(props)} caption={element.caption} />
      </figure>
      {props.children}
    </SlateElement>
  )
}

function safeImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const raw = value.trim()
  if (/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(raw)) return raw
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? raw : undefined
  } catch {
    return undefined
  }
}

export function PrintImageElement(props: SlateElementProps<TImageElement>) {
  const element = props.element as Record<string, unknown>
  const source = safeImageUrl(element.url)
  return (
    <SlateElement {...props}>
      <figure style={figureStyle(element)}>
        {/* The editor draws an image across its figure's full width, so print does too. */}
        {source ? <img src={source} alt={text(element.alt)} style={{ width: "100%" }} /> : null}
        <Caption label={numberLabel(props)} caption={element.caption} />
      </figure>
      {props.children}
    </SlateElement>
  )
}

function mathMarkup(expression: string, displayMode: boolean): string {
  // \tag is shown as the equation number instead, as in the PDF.
  const source = displayMode ? displayMathSource(expression) : expression
  try {
    // KaTeX's HTML output with its own fonts typesets like TeX; the MathML copy stays for screen readers.
    return katex.renderToString(source, { displayMode, output: "htmlAndMathml", throwOnError: false, strict: "ignore", trust: false, macros: { ...KATEX_MACROS } })
  } catch {
    const escaped = source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    return `<code>${escaped}</code>`
  }
}

export function PrintEquationElement(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const expression = text(element.texExpression)
  const target = printContextOf(props.editor)?.numbering.byId.get(nodeId(props))
  const number = target && !target.provisional ? target.numberLabel : undefined
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props} as="div">
      <div className="ul-equation" role="math" aria-label={expression}>
        {number ? <span className="ul-equation-number" aria-hidden="true" style={{ visibility: "hidden" }}>{number}</span> : null}
        <div className="ul-equation-body" dangerouslySetInnerHTML={{ __html: mathMarkup(expression, true) }} />
        {number ? <span className="ul-equation-number">{number}</span> : null}
      </div>
      {caption ? <div className="ul-equation-caption">{caption}</div> : null}
      {props.children}
    </SlateElement>
  )
}

export function PrintInlineEquationElement(props: SlateElementProps) {
  const expression = text((props.element as Record<string, unknown>).texExpression)
  const { children: _children, ...elementProps } = props
  return (
    <SlateElement {...elementProps} as="span" attributes={{ ...props.attributes, "data-block-id": nodeId(props), role: "math", "aria-label": expression }}>
      <span dangerouslySetInnerHTML={{ __html: mathMarkup(expression, false) }} />
    </SlateElement>
  )
}

/** Caption fragments: text runs with inline math typeset, as in the body. */
function CaptionContent({ caption }: { caption: unknown }) {
  if (!Array.isArray(caption)) return <>{mediaCaptionText(caption)}</>
  const parts: ReactNode[] = []
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return
    const record = node as Record<string, unknown>
    if (typeof record.text === "string") { parts.push(record.text); return }
    if (record.type === "inline_equation" && typeof record.texExpression === "string") {
      parts.push(<span key={parts.length} dangerouslySetInnerHTML={{ __html: mathMarkup(record.texExpression, false) }} />)
      return
    }
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  caption.forEach(visit)
  return <>{parts}</>
}

export function PrintTableElement(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const caption = mediaCaptionText(element.caption)
  const label = numberLabel(props)
  const styled = JSON.stringify(element.children ?? []).includes("\"borders\"")
  const colSizes = Array.isArray(element.colSizes) ? element.colSizes.filter((size): size is number => typeof size === "number" && size > 0) : []
  const total = colSizes.reduce((sum, size) => sum + size, 0)
  const rows = Array.isArray(element.children) ? element.children.length : 0
  // The indent the editor shows (Tab in a table's first cell), in CSS pixels.
  const marginLeft = typeof element.marginLeft === "number" && Number.isFinite(element.marginLeft) && element.marginLeft > 0 ? Math.min(element.marginLeft, 400) : 0
  // Short tables move whole to the next page; long ones split between rows with the header repeated.
  return (
    <SlateElement {...props} className={rows <= 12 ? "ul-table ul-table-keep" : "ul-table"} style={marginLeft > 0 ? { paddingLeft: marginLeft } : undefined}>
      {/* Stored widths fix the columns, as the editor lays them out; without them the table sizes to its content. */}
      <table {...(styled ? { "data-styled": "" } : {})} style={total > 0 ? { tableLayout: "fixed" } : undefined}>
        {caption || label ? <caption><span className="ul-caption-label">{label}{caption && label ? ": " : ""}</span><CaptionContent caption={element.caption} /></caption> : null}
        {total > 0 ? <colgroup>{colSizes.map((size, index) => <col key={index} style={{ width: `${((size / total) * 100).toFixed(2)}%` }} />)}</colgroup> : null}
        <tbody>{props.children}</tbody>
      </table>
    </SlateElement>
  )
}

export function PrintColumnGroupElement(props: SlateElementProps) {
  return <SlateElement {...props} className="ul-columns">{props.children}</SlateElement>
}

export function PrintColumnElement(props: SlateElementProps) {
  // A share of the row after its gaps, so the columns always add up to the text width.
  return <SlateElement {...props} style={columnFlexStyle((props.element as Record<string, unknown>).width)}>{props.children}</SlateElement>
}

/** Links print as real anchors so the PDF carries clickable link annotations (http, https and mailto only). */
export function PrintLinkElement(props: SlateElementProps) {
  const url = text((props.element as Record<string, unknown>).url)
  const safe = /^(?:https?:\/\/|mailto:)/i.test(url) ? url : undefined
  return <SlateElement {...props} as="a" attributes={{ ...props.attributes, ...(safe ? { href: safe } : {}) } as typeof props.attributes}>{props.children}</SlateElement>
}
