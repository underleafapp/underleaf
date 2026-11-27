import { SlateElement, type SlateElementProps } from "platejs/static"
import { NodeApi, type SlateEditor, type TElement } from "platejs"
import type { ReactNode } from "react"
import type { ReferenceNumbering } from "@underleaf/document-core/numbering"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, REF_NODE_DATA_SCHEMA } from "@underleaf/document-core/references"
import { formatBibliography, type BibliographyRun } from "@underleaf/document-core/bibliography-format"
import { printContextOf } from "../print-context"
import { blockAnchor, headingNumber } from "./numbers"

/**
 * Print components for page-aware nodes: numbered headings, cross
 * references (including "page 4"), citations, the reference list, the table
 * of contents and footnotes. Page numbers are `data-page-of` slots that
 * `paginate()` fills after layout.
 */

type Rec = Record<string, unknown>

function numberingOf(editor: SlateEditor | undefined): ReferenceNumbering | undefined {
  return editor ? printContextOf(editor)?.numbering : undefined
}

/** Ids for bibliography items: keys allow characters ids and URLs handle badly. */
export function citationAnchor(key: string): string {
  return `cite-${key.replace(/[^A-Za-z0-9_-]/g, (char) => `_${char.charCodeAt(0).toString(16)}_`)}`
}

/** Slot that shows the page on which the element with `anchor` starts. */
export function PageSlot({ anchor }: { anchor: string }) {
  return <span className="ul-page" data-page-of={anchor}>0</span>
}

const BROKEN = <span className="ul-broken">??</span>

// --- Headings ---------------------------------------------------------------

function headingComponent(tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
  return function HeadingElementPrint(props: SlateElementProps) {
    const numbering = numberingOf(props.editor)
    const number = numbering ? headingNumber(props.element as Rec, numbering) : undefined
    return (
      <SlateElement {...props} as={tag}>
        {number !== undefined ? <span className="ul-heading-number" contentEditable={false}>{number}</span> : null}
        {number !== undefined ? " " : null}
        {props.children}
      </SlateElement>
    )
  }
}

export const HeadingElementsPrint = {
  h1: headingComponent("h1"), h2: headingComponent("h2"), h3: headingComponent("h3"),
  h4: headingComponent("h4"), h5: headingComponent("h5"), h6: headingComponent("h6"),
}

// --- Cross references and citations ------------------------------------------

export function RefElementPrint(props: SlateElementProps) {
  const element = props.element as Rec
  const numbering = numberingOf(props.editor)
  const parsed = REF_NODE_DATA_SCHEMA.safeParse(element)
  const resolved = parsed.success && numbering?.index.referenced.has(parsed.data.target) ? numbering.byId.get(parsed.data.target) : undefined
  let content: ReactNode = BROKEN
  if (parsed.success && resolved) {
    const anchor = blockAnchor(parsed.data.target)
    if (parsed.data.form === "page") content = <a className="ul-ref ul-ref-page" href={`#${anchor}`}><PageSlot anchor={anchor} /></a>
    else {
      const label = numbering!.refLabel(element)
      content = label === "??" ? BROKEN : <a className="ul-ref" href={`#${anchor}`}>{label}</a>
    }
  }
  return (
    <SlateElement {...props} as="span">
      {content}
      {props.children}
    </SlateElement>
  )
}

export function CiteElementPrint(props: SlateElementProps) {
  const element = props.element as Rec
  const numbering = numberingOf(props.editor)
  const label = numbering?.citeLabel(element) ?? "[?]"
  const keys = Array.isArray(element.keys) ? element.keys.filter((key): key is string => typeof key === "string") : []
  return (
    <SlateElement {...props} as="span">
      {label === "[?]" || keys.length === 0
        ? <span className="ul-broken">[?]</span>
        : <a className="ul-cite" href={`#${citationAnchor(keys[0])}`}>{label}</a>}
      {props.children}
    </SlateElement>
  )
}

// --- Reference list -----------------------------------------------------------

function Runs({ runs }: { runs: readonly BibliographyRun[] }) {
  return <>{runs.map((run, index) => {
    const text = run.italic ? <i>{run.text}</i> : run.text
    return run.href ? <a key={index} href={run.href}>{text}</a> : <span key={index}>{text}</span>
  })}</>
}

/**
 * The reference list: only the first
 * bibliography block renders, only cited entries appear, and nothing prints
 * when nothing is cited. A "References" heading right before the block
 * replaces the block's own title.
 */
export function BibliographyElementPrint(props: SlateElementProps) {
  const element = props.element as Rec
  const numbering = numberingOf(props.editor)
  const index = numbering?.index
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(element)
  const renders = numbering && index && parsed.success && element.id === index.bibliographyId && index.citedKeys.size > 0
  const items = renders ? formatBibliography(numbering.entries, numbering.citationStyle, numbering.citationOrder) : []
  const title = parsed.success ? (parsed.data.title === undefined ? (index?.bibliographyHeaded ? "" : "References") : parsed.data.title) : ""
  const numeric = items.some((item) => item.label !== undefined)
  return (
    <SlateElement {...props} as="section" className="ul-bibliography">
      {renders && title ? <h2 className="ul-bibliography-title">{title}</h2> : null}
      {renders
        ? (
          <ol className={numeric ? "ul-bib ul-bib-numeric" : "ul-bib ul-bib-hanging"}>
            {items.map((item) => (
              <li key={item.key} id={citationAnchor(item.key)} className="ul-bib-item">
                {item.label !== undefined ? <span className="ul-bib-label">{item.label}</span> : null}
                <span className="ul-bib-body"><Runs runs={item.runs} /></span>
              </li>
            ))}
          </ol>
        )
        : null}
      {props.children}
    </SlateElement>
  )
}

// --- Table of contents ----------------------------------------------------------

export interface TocEntry {
  id: string
  level: number
  number?: string
  title: string
}

/** Headings in document order, plus the reference list when it prints a title. */
export function tocEntries(editor: SlateEditor, numbering: ReferenceNumbering | undefined): TocEntry[] {
  const entries: TocEntry[] = []
  for (const [node] of editor.api.nodes<TElement>({ at: [], match: (candidate) => typeof (candidate as Rec).type === "string" })) {
    const record = node as Rec
    const type = String(record.type)
    const level = /^h([1-6])$/.exec(type)?.[1]
    const id = typeof record.id === "string" ? record.id : ""
    if (level && id) {
      const title = NodeApi.string(node).trim()
      if (title) entries.push({ id, level: Number(level), number: numbering ? headingNumber(record, numbering) : undefined, title })
    } else if (type === "bibliography" && id && numbering && id === numbering.index.bibliographyId && numbering.index.citedKeys.size > 0 && !numbering.index.bibliographyHeaded) {
      const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(record)
      const title = parsed.success ? parsed.data.title ?? "References" : ""
      if (title) entries.push({ id, level: 1, title })
    }
  }
  return entries
}

export function TocElementPrint(props: SlateElementProps) {
  const element = props.element as Rec
  const numbering = numberingOf(props.editor)
  const entries = props.editor ? tocEntries(props.editor, numbering) : []
  const top = entries.reduce((min, entry) => Math.min(min, entry.level), 6)
  const title = typeof element.title === "string" ? element.title : "Table of Contents"
  return (
    <SlateElement {...props} as="nav" className="ul-toc">
      {title ? <h2 className="ul-toc-title">{title}</h2> : null}
      <ol className="ul-toc-list">
        {entries.map((entry) => {
          const anchor = blockAnchor(entry.id)
          return (
            <li key={entry.id} className={`ul-toc-entry ul-toc-level-${entry.level - top + 1}`}>
              <a href={`#${anchor}`}>
                {entry.number !== undefined ? <span className="ul-toc-number">{entry.number}</span> : null}
                <span className="ul-toc-text">{entry.title}</span>
                <span className="ul-toc-leader" aria-hidden="true" />
                <PageSlot anchor={anchor} />
              </a>
            </li>
          )
        })}
      </ol>
      {props.children}
    </SlateElement>
  )
}

// --- Footnotes -------------------------------------------------------------------

/** The note itself: Paged.js floats it to the foot of the page and leaves a call. */
export function FootnoteElementPrint(props: SlateElementProps) {
  const n = String((props.element as Rec).n ?? "")
  return (
    <SlateElement {...props} as="span" className="ul-footnote" attributes={{ ...props.attributes, "data-n": n, id: `fn-${n}` } as SlateElementProps["attributes"]}>
      {props.children}
    </SlateElement>
  )
}

/** A second reference to the same footnote: the number again, linked to the note. */
export function FootnoteAgainElementPrint(props: SlateElementProps) {
  const n = String((props.element as Rec).n ?? "")
  return (
    <SlateElement {...props} as="span" className="ul-footnote-again">
      <a href={`#fn-${n}`}>{n}</a>
      {props.children}
    </SlateElement>
  )
}
