import { SlateElement, type SlateElementProps } from "platejs/static"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, findBibliography } from "@underleaf/document-core/references"
import { getCitationStyle, isNumericCitationStyle } from "@underleaf/document-core/citation-format"
import type { ReferenceNumbering } from "@underleaf/document-core/numbering"
import { bibliographyContent } from "./csl-bibliography"
import { referenceNumbering } from "./reference-numbering"

const documentReferences = new WeakMap<object, ReferenceNumbering>()

function numbering(children: SlateElementProps["editor"]["children"]) {
  const cached = documentReferences.get(children)
  if (cached) return cached
  const bibliography = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(findBibliography(children))
  const format = bibliography.success ? getCitationStyle(bibliography.data.style ?? "ieee") : undefined
  const result = referenceNumbering(children, undefined, format)
  documentReferences.set(children, result)
  return result
}

export function RefElementStatic(props: SlateElementProps) {
  const target = (props.element as Record<string, unknown>).target
  const document = numbering(props.editor.children)
  const label = document.refLabel(props.element)
  return (
    <SlateElement {...props} as="span">
      <a href={typeof target === "string" ? `#block-${target}` : undefined}>{label}</a>
      {props.children}
    </SlateElement>
  )
}

export function CiteElementStatic(props: SlateElementProps) {
  const document = numbering(props.editor.children)
  const label = document.citeLabel(props.element)
  return (
    <SlateElement {...props} as="span">
      {document.citationStyle === "nature" && props.element.form !== "prose" && label !== "[?]" ? <sup>{label}</sup> : label}
      {props.children}
    </SlateElement>
  )
}

export function BibliographyElementStatic(props: SlateElementProps) {
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(props.element)
  const document = numbering(props.editor.children)
  const entries = document.index.bibliographyId === props.element.id ? document.bibliography : []
  const numeric = isNumericCitationStyle(document.citationStyle)
  const title = parsed.success ? parsed.data.title ?? (document.index.bibliographyHeaded ? "" : "References") : "References"
  return (
    <SlateElement {...props}>
      <section>
        {entries.length && title ? <h2 className="ul-bibliography-title">{title}</h2> : null}
        {entries.length > 0 && (
          <ol className={`ul-bib ${numeric ? "ul-bib-numeric" : "ul-bib-hanging"}`} style={{ listStyle: "none", paddingLeft: numeric ? 0 : undefined }}>
            {entries.map(({ key, html }) => {
              const { label, body } = bibliographyContent(html)
              return (
                <li key={key} id={`ref-${key}`} className="ul-bib-item">
                  {label ? <span className="ul-bib-label">{label} </span> : null}
                  <span>{body}</span>
                </li>
              )
            })}
          </ol>
        )}
        {!parsed.success && <p role="alert">Invalid bibliography</p>}
      </section>
      {props.children}
    </SlateElement>
  )
}
