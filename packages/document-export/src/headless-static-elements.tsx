import katex from "katex"
import { getDateDisplayLabel } from "@platejs/date"
import { BaseCalloutPlugin } from "@platejs/callout"
import { BaseCodeBlockPlugin, BaseCodeLinePlugin, BaseCodeSyntaxPlugin } from "@platejs/code-block"
import type { TFootnoteElement } from "@platejs/footnote"
import { BaseListPlugin, isOrderedList } from "@platejs/list"
import { BaseColumnItemPlugin, BaseColumnPlugin } from "@platejs/layout"
import { tocEntries } from "./print/toc"
import { SlateElement, SlateLeaf, type SlateElementProps, type SlateLeafProps } from "platejs/static"
import { createSlatePlugin, KEYS, type RenderStaticNodeWrapper, type SlateEditor, type TListElement } from "platejs"
import type { ReactNode } from "react"
import { calloutVariantOf, CALLOUT_VARIANTS } from "./callout-colors"
import { COLUMN_GAP, columnFlexStyle } from "./column-layout"
import { resolveCalloutEmoji, resolveCalloutIcon, resolveCalloutId } from "./callout-icons"
import { normalizeChartData } from "./chart-model"
import { mediaCaptionText } from "./media-caption"
import { dividerStyle } from "./divider-style"

const HeadlessEquationBasePlugin = createSlatePlugin({
  key: KEYS.equation,
  node: { isElement: true, isVoid: true },
})

const HeadlessInlineEquationBasePlugin = createSlatePlugin({
  key: KEYS.inlineEquation,
  node: { isElement: true, isInline: true, isVoid: true },
})

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function generatedMediaUrl(element: Record<string, unknown>): string | undefined {
  const value = element.renderedMediaUrl
  return typeof value === "string" && value.startsWith("data:image/") ? value : undefined
}

function safeMediaUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const raw = value.trim()
  if (!raw || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return undefined
  if (/^data:(?:audio|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(raw)) return raw
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "blob:" ? raw : undefined
  } catch {
    try {
      const decoded = decodeURIComponent(raw)
      if (decoded.includes("\\") || decoded.split(/[?#]/, 1)[0]?.split("/").includes("..")) return undefined
    } catch {
      return undefined
    }
    return raw.startsWith("//") ? undefined : raw
  }
}

function elementUrl(element: Record<string, unknown>): string | undefined {
  return safeMediaUrl(element.url ?? element.src ?? element.imageUrl)
}

function mediaFigure(props: SlateElementProps, fallback: ReactNode, label: string) {
  const element = props.element as Record<string, unknown>
  const caption = mediaCaptionText(element.caption)
  const source = generatedMediaUrl(element)
  const alt = text(element.title) || text(element.caption) || label
  return (
    <SlateElement {...props}>
      <figure style={{ margin: "1rem auto", maxWidth: "100%", textAlign: "center" }}>
        {source
          ? <img src={source} alt={alt} style={{ maxWidth: "100%", height: "auto" }} />
          : fallback}
        {caption ? <figcaption style={{ marginTop: 8, fontStyle: "italic", textAlign: "center" }}>{caption}</figcaption> : null}
      </figure>
      {props.children}
    </SlateElement>
  )
}

export function MermaidElementStatic(props: SlateElementProps) {
  const source = text((props.element as Record<string, unknown>).source)
  return (
    <>
      {mediaFigure(props, <pre><code>{source || "Empty Mermaid diagram"}</code></pre>, "Mermaid diagram")}
      {source ? <details><summary>Diagram source</summary><pre><code>{source}</code></pre></details> : null}
    </>
  )
}

export function MermaidElementDocx(props: SlateElementProps) {
  const source = text((props.element as Record<string, unknown>).source)
  const image = mediaFigure(props, <p>{source || "Empty Mermaid diagram"}</p>, "Mermaid diagram")
  return <>{image}{source ? <pre><code>{source}</code></pre> : null}</>
}

export function DrawingElementStatic(props: SlateElementProps) {
  return mediaFigure(props, <p role="img" aria-label="Empty drawing">Empty drawing</p>, "Drawing")
}

function chartDescription(element: Record<string, unknown>): string {
  const model = normalizeChartData(element)
  const values = model.datasets.flatMap((dataset) => dataset.data.map((value, index) => `${dataset.label}: ${model.labels[index] ?? ""} ${value}`))
  return [model.title || "Chart", ...values].join("; ")
}

function chartDataTable(element: Record<string, unknown>) {
  const model = normalizeChartData(element)
  if (model.labels.length === 0 || model.datasets.length === 0) {
    return <p>No chart data is available.</p>
  }
  return (
    <table>
      <caption>{model.title || "Chart data"}</caption>
      <thead><tr><th scope="col">Category</th>{model.datasets.map((dataset, index) => <th scope="col" key={index}>{dataset.label}</th>)}</tr></thead>
      <tbody>{model.labels.map((label, row) => <tr key={row}>
        <th scope="row">{label}</th>
        {model.datasets.map((dataset, column) => <td key={column}>{dataset.data[row] ?? 0}</td>)}
      </tr>)}</tbody>
    </table>
  )
}

export function ChartElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const table = chartDataTable(element)
  const source = generatedMediaUrl(element)
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props}>
      <figure style={{ margin: "1rem auto", maxWidth: "100%", textAlign: "center" }}>
        {source
          ? <img src={source} alt={chartDescription(element)} style={{ maxWidth: "100%", height: "auto" }} />
          : table}
        {caption ? <figcaption style={{ marginTop: 8, fontStyle: "italic" }}>{caption}</figcaption> : null}
      </figure>
      {source ? <details><summary>Chart data</summary>{table}</details> : null}
      {props.children}
    </SlateElement>
  )
}

export function ChartElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const description = chartDescription(element)
  const source = generatedMediaUrl(element)
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props}>
      {source ? <p><img src={source} alt={description} /></p> : null}
      {caption ? <p style={{ textAlign: "center", fontStyle: "italic" }}>{caption}</p> : null}
      {chartDataTable(element)}
      {props.children}
    </SlateElement>
  )
}

function equationMarkup(props: SlateElementProps, displayMode: boolean): string {
  const expression = text((props.element as Record<string, unknown>).texExpression)
  try {
    return katex.renderToString(expression, {
      displayMode,
      output: "mathml",
      throwOnError: false,
      strict: "ignore",
      trust: false,
    })
  } catch {
    return `<math><semantics><mtext>${expression.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</mtext><annotation encoding="application/x-tex">${expression.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</annotation></semantics></math>`
  }
}

export function EquationElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const caption = mediaCaptionText(element.caption)
  const markup = equationMarkup(props, true)
  return (
    <SlateElement {...props} as="div">
      <div role="math" aria-label={text(element.texExpression)} dangerouslySetInnerHTML={{ __html: markup }} />
      {caption ? <div style={{ textAlign: "center", fontStyle: "italic" }}>{caption}</div> : null}
      {props.children}
    </SlateElement>
  )
}

export function InlineEquationElementStatic(props: SlateElementProps) {
  const markup = equationMarkup(props, false)
  const { children: _children, ...elementProps } = props
  return (
    <SlateElement {...elementProps} as="span" attributes={{ ...props.attributes, "data-block-id": text(props.element.id), role: "math", "aria-label": text((props.element as Record<string, unknown>).texExpression) }}>
      <span dangerouslySetInnerHTML={{ __html: markup }} />
    </SlateElement>
  )
}

export function EquationElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const expression = text(element.texExpression) || "[Empty equation]"
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props} as="div">
      <p data-tex-expression={text(element.texExpression)} style={{ fontFamily: "Cambria Math, Consolas, monospace", textAlign: "center" }}>{expression}</p>
      {caption ? <p style={{ textAlign: "center", fontStyle: "italic" }}>{caption}</p> : null}
      {props.children}
    </SlateElement>
  )
}

export function InlineEquationElementDocx(props: SlateElementProps) {
  const expression = text((props.element as Record<string, unknown>).texExpression) || "[equation]"
  return <SlateElement {...props} as="span" data-tex-expression={expression} style={{ fontFamily: "Cambria Math, Consolas, monospace" }}>{expression}</SlateElement>
}

function footnoteAnchor(identifier: unknown): string {
  return encodeURIComponent(text(identifier))
}

export function FootnoteReferenceElementStatic(props: SlateElementProps<TFootnoteElement>) {
  const identifier = text(props.element.identifier)
  const referenceId = text(props.element.id)
  return (
    <SlateElement {...props} as="sup">
      {props.children}<a id={`footnote-ref-${footnoteAnchor(referenceId)}`} href={`#footnote-${footnoteAnchor(identifier)}`}>[{identifier}]</a>
    </SlateElement>
  )
}

export function FootnoteDefinitionElementStatic(props: SlateElementProps<TFootnoteElement>) {
  const identifier = text(props.element.identifier)
  const firstReference = props.editor
    ? Array.from(props.editor.api.nodes({
        at: [],
        match: (node) => node.type === KEYS.footnoteReference && node.identifier === identifier,
      }))[0]?.[0]
    : undefined
  const referenceId = firstReference && "id" in firstReference ? text(firstReference.id) : ""
  return (
    <SlateElement
      {...props}
      as="div"
      attributes={{ ...props.attributes, id: `footnote-${footnoteAnchor(identifier)}` }}
      style={{ display: "flex", gap: 8, marginTop: 8 }}
    >
      <span>{referenceId
        ? <a href={`#footnote-ref-${footnoteAnchor(referenceId)}`}>{identifier}</a>
        : identifier}</span>
      <span>{props.children}</span>
    </SlateElement>
  )
}

export function CalloutElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const variant = calloutVariantOf(element, resolveCalloutId(element.icon))
  const palette = CALLOUT_VARIANTS[variant]
  const accent = `var(--ul-callout-${variant}-accent, ${palette.accent})`
  const Icon = resolveCalloutIcon(element.icon)
  // Theme variables (print CSS) retint callouts for dark pages; other exports use the light palette.
  const background = typeof element.backgroundColor === "string" ? element.backgroundColor : `var(--ul-callout-${variant}-fill, ${palette.fill})`
  const title = typeof element.title === "string" ? element.title.trim() : ""
  return (
    <SlateElement {...props} as="aside" attributes={{ ...props.attributes, role: "note" }} style={{ margin: "0.5rem 0", padding: "0.75rem 1rem", borderLeft: `3px solid ${accent}`, backgroundColor: background }}>
      {/* The same icon the editor shows, drawn as vector art so it prints sharp in the style's color. */}
      {title ? (
        <div className="ul-callout-title" style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, marginBottom: "0.25em" }}>
          <span aria-hidden="true" style={{ color: accent, display: "inline-flex", alignItems: "center" }}><Icon size="1.15em" weight="duotone" /></span>
          <span>{title}</span>
        </div>
      ) : (
        <span aria-hidden="true" style={{ marginRight: 8, color: accent, display: "inline-flex", alignItems: "center", height: "calc(var(--ul-leading, 1.4) * 1em)" }}><Icon size="1.15em" weight="duotone" /></span>
      )}
      {props.children}
    </SlateElement>
  )
}

export function CalloutElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const palette = CALLOUT_VARIANTS[calloutVariantOf(element, resolveCalloutId(element.icon))]
  const background = typeof element.backgroundColor === "string" ? element.backgroundColor : palette.fill
  return (
    <SlateElement {...props}>
      <table style={{ width: "100%", borderCollapse: "collapse", borderLeft: `3px solid ${palette.accent}`, backgroundColor: background }}>
        <tbody><tr>
          <td style={{ width: 32, verticalAlign: "top" }}>{resolveCalloutEmoji(element.icon)}</td>
          <td style={{ verticalAlign: "top" }}>{props.children}</td>
        </tr></tbody>
      </table>
    </SlateElement>
  )
}

function headingList(editor?: SlateEditor): Array<{ id: string; depth: number; title: string }> {
  if (!editor) return []
  // The same headings as the PDF's table of contents (none from inside tables).
  const entries = tocEntries(editor.children, undefined)
  return entries.map((entry) => ({ id: entry.id, title: entry.title, depth: entry.level }))
}

export function TocElementStatic(props: SlateElementProps) {
  const headings = headingList(props.editor)
  return (
    <SlateElement {...props}>
      {headings.length > 0
        ? headings.map((heading) => <a key={heading.id} href={`#block-${encodeURIComponent(heading.id)}`} style={{ display: "block", margin: "0.375rem 0", paddingLeft: (heading.depth - 1) * 24 }}>{heading.title}</a>)
        : <p>Create a heading to display the table of contents.</p>}
      {props.children}
    </SlateElement>
  )
}

export function TocElementDocx(props: SlateElementProps) {
  const headings = headingList(props.editor)
  return (
    <SlateElement {...props}>
      {headings.length > 0
        ? headings.map((heading) => <p key={heading.id} style={{ margin: "4pt 0", paddingLeft: `${(heading.depth - 1) * 18}pt` }}><a href={`#${encodeURIComponent(heading.id)}`}>{heading.title}</a></p>)
        : <p>Create a heading to display the table of contents.</p>}
      {props.children}
    </SlateElement>
  )
}

export function PageBreakElementStatic(props: SlateElementProps) {
  return <SlateElement {...props} as="div" attributes={{ ...props.attributes, "aria-label": "Page break" }} style={{ breakAfter: "page", pageBreakAfter: "always", height: 0 }} />
}

export function PageBreakElementDocx(props: SlateElementProps) {
  return <SlateElement {...props} as="div" className="page-break" style={{ pageBreakAfter: "always" }} />
}

export function VideoElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props}>
      <figure>
        {url ? <video controls preload="metadata" src={url} style={{ maxWidth: "100%" }} /> : <p>{text(element.name) || "Video source unavailable"}</p>}
        {caption ? <figcaption>{caption}</figcaption> : null}
      </figure>
      {props.children}
    </SlateElement>
  )
}

export function VideoElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <p>Video: {url}</p> : null}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function AudioElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <audio controls preload="metadata" src={url} /> : <p>{text(element.name) || "Audio source unavailable"}</p>}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function AudioElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <p>Audio: {url}</p> : null}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function FileElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const name = text(element.name) || text(element.fileName) || "Download file"
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <a href={url} rel="noopener noreferrer">{name}</a> : <span>{name}</span>}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function MediaEmbedElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <p><a href={url} rel="noopener noreferrer">Open embedded media</a>: {url}</p> : <p>Embedded media source unavailable.</p>}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function MediaEmbedElementDocx(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const url = elementUrl(element)
  const caption = mediaCaptionText(element.caption)
  return <SlateElement {...props}>{url ? <p>{url}</p> : null}{caption ? <p>{caption}</p> : null}{props.children}</SlateElement>
}

export function ToggleElementStatic(props: SlateElementProps) {
  const title = text((props.element as Record<string, unknown>).title) || "Details"
  return <SlateElement {...props} as="details"><summary>{title}</summary>{props.children}</SlateElement>
}

export function ToggleElementDocx(props: SlateElementProps) {
  const title = text((props.element as Record<string, unknown>).title)
  return <SlateElement {...props}>{title ? <p><strong>{title}</strong></p> : null}{props.children}</SlateElement>
}

export function DateElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const value = getDateDisplayLabel(element as Parameters<typeof getDateDisplayLabel>[0]) ?? "Pick a date"
  return <SlateElement {...props} as="time" attributes={{ ...props.attributes, "data-block-id": text(element.id), dateTime: text(element.date) || undefined }}>{value}</SlateElement>
}

export function HrElementStatic(props: SlateElementProps) {
  return <SlateElement {...props}><hr style={dividerStyle(props.element)} />{props.children}</SlateElement>
}

export function ColumnGroupElementStatic(props: SlateElementProps) {
  return <SlateElement {...props} style={{ display: "flex", gap: COLUMN_GAP, width: "100%" }}>{props.children}</SlateElement>
}

export function ColumnElementStatic(props: SlateElementProps) {
  return <SlateElement {...props} style={columnFlexStyle((props.element as Record<string, unknown>).width)}>{props.children}</SlateElement>
}

export function ColumnGroupElementDocx(props: SlateElementProps) {
  return <SlateElement {...props}><table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}><tbody><tr>{props.children}</tr></tbody></table></SlateElement>
}

export function ColumnElementDocx(props: SlateElementProps) {
  const width = (props.element as Record<string, unknown>).width
  return <SlateElement {...props} as="td" style={{ width: typeof width === "string" ? width : undefined, verticalAlign: "top", padding: "4px 8px", border: "none" }}>{props.children}</SlateElement>
}

export function PlaceholderElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const label = text(element.name) || text(element.text) || "Content placeholder"
  return <SlateElement {...props}><p>{label}</p>{props.children}</SlateElement>
}

export const HeadlessColumnPlugin = /* @__PURE__ */ BaseColumnPlugin.withComponent(ColumnGroupElementStatic)
export const HeadlessColumnItemPlugin = /* @__PURE__ */ BaseColumnItemPlugin.withComponent(ColumnElementStatic)

export function CodeBlockElementStatic(props: SlateElementProps) {
  const language = text((props.element as Record<string, unknown>).lang)
  return <SlateElement {...props}><pre data-language={language || undefined}><code>{props.children}</code></pre></SlateElement>
}

export function CodeBlockElementDocx(props: SlateElementProps) {
  // Word's HTML converter forces <pre> to Courier. Styled block/line elements
  // preserve the explicit font while keeping the native line structure.
  return <SlateElement {...props}><div style={{ backgroundColor: "#f5f5f5", border: "1px solid #e0e0e0", padding: "12pt", whiteSpace: "pre-wrap" }}>{props.children}</div></SlateElement>
}

export function CodeLineElementStatic(props: SlateElementProps) {
  return <SlateElement {...props} />
}

export function CodeLineElementDocx(props: SlateElementProps) {
  return <SlateElement {...props} as="p" style={{ fontFamily: "'Courier New', Consolas, monospace", margin: 0 }} />
}

export function CodeSyntaxLeafStatic(props: SlateLeafProps) {
  const className = typeof props.leaf.className === "string" ? props.leaf.className : undefined
  return <SlateLeaf {...props} className={className} />
}

export function CodeSyntaxLeafDocx(props: SlateLeafProps) {
  return <span style={{ fontFamily: "'Courier New', Consolas, monospace", whiteSpace: "pre-wrap" }}>{props.leaf.text}</span>
}

export const ListBelowNodeStatic: RenderStaticNodeWrapper = (props) => {
  if (!(props.element as TListElement).listStyleType) return
  return (listProps) => {
    const element = listProps.element as TListElement
    const ordered = isOrderedList(element)
    const listStyleType = element.listStyleType
    const Tag = ordered ? "ol" : "ul"
    const indent = typeof element.indent === "number" ? element.indent * 24 : 0
    if (listStyleType === "todo") {
      return <ul style={{ listStyle: "none", margin: 0, padding: 0, marginLeft: indent }}><li><span aria-hidden="true">{element.checked ? "☑" : "☐"}</span> {listProps.children}</li></ul>
    }
    return <Tag start={ordered ? element.listRestart ?? element.listStart : undefined} style={{ listStyleType, marginLeft: indent }}><li>{listProps.children}</li></Tag>
  }
}

export const HeadlessCalloutPlugin = /* @__PURE__ */ BaseCalloutPlugin.withComponent(CalloutElementStatic)
export const HeadlessEquationPlugin = /* @__PURE__ */ HeadlessEquationBasePlugin.withComponent(EquationElementStatic)
export const HeadlessInlineEquationPlugin = /* @__PURE__ */ HeadlessInlineEquationBasePlugin.withComponent(InlineEquationElementStatic)
export const HeadlessCodeBlockPlugin = /* @__PURE__ */ BaseCodeBlockPlugin.configure({ node: { component: CodeBlockElementStatic } })
export const HeadlessCodeBlockPluginDocx = /* @__PURE__ */ BaseCodeBlockPlugin.configure({ node: { component: CodeBlockElementDocx } })
export const HeadlessCodeLinePlugin = /* @__PURE__ */ BaseCodeLinePlugin.withComponent(CodeLineElementStatic)
export const HeadlessCodeLinePluginDocx = /* @__PURE__ */ BaseCodeLinePlugin.withComponent(CodeLineElementDocx)
export const HeadlessCodeSyntaxPlugin = /* @__PURE__ */ BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafStatic)
export const HeadlessListPlugin = /* @__PURE__ */ BaseListPlugin.configure({ render: { belowNodes: ListBelowNodeStatic } })

/** Links print as real anchors; without this Plate renders an element that breaks the line. */
export function LinkElementStatic(props: SlateElementProps) {
  const url = typeof props.element.url === "string" ? props.element.url.trim() : ""
  const href = /^(?:https?:|mailto:|#)/i.test(url) ? url : undefined
  return (
    <SlateElement {...props} as="a" attributes={{ ...props.attributes, ...(href ? { href } : {}) }}>
      {props.children}
    </SlateElement>
  )
}
