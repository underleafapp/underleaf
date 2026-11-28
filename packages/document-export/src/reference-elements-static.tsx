import { SlateElement, type SlateElementProps } from "platejs/static"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, type BibliographyEntry } from "@underleaf/document-core/references"

/** Short human form of one entry: "Smith, Doe (2020). Title. Venue." */
export function formatBibliographyEntry(entry: BibliographyEntry): string {
  const authors = entry.authors?.map((name) => name.split(",")[0].trim()).join(", ")
  return [
    [authors, entry.year === undefined ? undefined : `(${entry.year})`].filter(Boolean).join(" "),
    entry.title,
    entry.venue,
  ].filter(Boolean).join(". ") + "."
}

export function RefElementStatic(props: SlateElementProps) {
  const target = (props.element as Record<string, unknown>).target
  return (
    <SlateElement {...props} as="span">
      <a href={typeof target === "string" ? `#${target}` : undefined}>[ref]</a>
      {props.children}
    </SlateElement>
  )
}

export function CiteElementStatic(props: SlateElementProps) {
  const keys = (props.element as Record<string, unknown>).keys
  return (
    <SlateElement {...props} as="span">
      [{Array.isArray(keys) ? keys.filter((key) => typeof key === "string").join(", ") : "?"}]
      {props.children}
    </SlateElement>
  )
}

export function BibliographyElementStatic(props: SlateElementProps) {
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(props.element)
  const title = parsed.success ? parsed.data.title ?? "References" : "References"
  return (
    <SlateElement {...props}>
      <section>
        {title ? <h2>{title}</h2> : null}
        {parsed.success
          ? <ol>{parsed.data.entries.map((entry) => <li key={entry.key} id={`ref-${entry.key}`}>{formatBibliographyEntry(entry)}</li>)}</ol>
          : <p role="alert">Invalid bibliography</p>}
      </section>
      {props.children}
    </SlateElement>
  )
}
