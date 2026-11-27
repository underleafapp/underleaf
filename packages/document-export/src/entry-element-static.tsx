import type { CSSProperties, ReactNode } from "react"
import katex from "katex"
import { SlateElement, type SlateElementProps } from "platejs/static"
import {
  ENTRY_KIND_DEFINITIONS,
  entryDateRange,
  entryKindOf,
  entryLinks,
  entryList,
  entryText,
  entryVariantOf,
} from "@underleaf/document-core/entry"

/**
 * The rendered look of a record block, shared by the editor (where clicking
 * it opens the edit card) and the static HTML export. Inline styles keep it
 * independent of the editor's CSS; colors use currentColor so it follows the
 * page's text color in both themes.
 */

type Entry = Readonly<Record<string, unknown>>

const muted: CSSProperties = { opacity: 0.65 }
const row: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "1em", alignItems: "baseline" }

function Dot({ items }: { items: ReactNode[] }) {
  const visible = items.filter((item) => item !== "" && item !== null && item !== undefined && item !== false)
  return <>{visible.map((item, index) => <span key={index}>{index > 0 ? <span style={{ ...muted, padding: "0 0.35em" }}>·</span> : null}{item}</span>)}</>
}

function Bullets({ items }: { items: string[] }) {
  if (!items.length) return null
  return <ul style={{ margin: "0.3em 0 0", paddingLeft: "1.2em", listStyleType: "disc" }}>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
}

function Paragraphs({ value }: { value: string }) {
  if (!value) return null
  return <>{value.split(/\n\s*\n/).map((paragraph, index) => <p key={index} style={{ margin: "0.3em 0 0", whiteSpace: "pre-line" }}>{paragraph}</p>)}</>
}

function Technologies({ entry }: { entry: Entry }) {
  const items = entryList(entry, "technologies")
  return items.length ? <div style={{ ...muted, fontSize: "0.9em", marginTop: "0.3em" }}>{items.join(", ")}</div> : null
}

function Placeholder({ label }: { label: string }) {
  return <span style={{ opacity: 0.4, fontStyle: "italic" }}>{label}</span>
}

function PositionLike({ entry, title, organization, extra }: { entry: Entry; title: string; organization: string; extra?: ReactNode[] }) {
  const compact = entryVariantOf(entry) === "compact"
  const location = entryText(entry, "location")
  const dates = entryDateRange(entry)
  const name = ENTRY_KIND_DEFINITIONS[entryKindOf(entry)].name
  const heading = title ? <strong>{title}</strong> : organization ? <strong>{organization}</strong> : <Placeholder label={`Empty ${name.toLowerCase()} — click to fill in`} />
  return (
    <>
      <div style={row}>
        <div>{compact ? <Dot items={[heading, title ? organization : "", location]} /> : heading}</div>
        {dates ? <div style={{ ...muted, whiteSpace: "nowrap" }}>{dates}</div> : null}
      </div>
      {!compact && (title && organization || location) ? <div><Dot items={[title && organization ? <em>{organization}</em> : "", location]} /></div> : null}
      {extra?.some(Boolean) ? <div><Dot items={extra} /></div> : null}
      <Paragraphs value={entryText(entry, "summary")} />
      <Bullets items={entryList(entry, "bullets")} />
      <Technologies entry={entry} />
    </>
  )
}

function Contact({ entry }: { entry: Entry }) {
  const name = entryText(entry, "name")
  const headline = entryText(entry, "headline")
  const email = entryText(entry, "email")
  const details: ReactNode[] = [
    email,
    entryText(entry, "phone"),
    entryText(entry, "location"),
    ...entryLinks(entry).map((item) => item.label),
  ]
  const nameNode = name ? <div style={{ fontSize: "1.8em", fontWeight: 700, lineHeight: 1.15 }}>{name}</div> : <Placeholder label="Your name — click to fill in" />
  const headlineNode = headline ? <div style={{ ...muted, fontSize: "1.05em" }}>{headline}</div> : null
  if (entryVariantOf(entry) === "split") {
    return (
      <div style={{ ...row, alignItems: "flex-end" }}>
        <div>{nameNode}{headlineNode}</div>
        <div style={{ textAlign: "right", fontSize: "0.9em" }}>{details.filter(Boolean).map((item, index) => <div key={index}>{item}</div>)}</div>
      </div>
    )
  }
  return (
    <div style={{ textAlign: "center" }}>
      {nameNode}
      {headlineNode}
      <div style={{ fontSize: "0.9em", marginTop: "0.2em" }}><Dot items={details} /></div>
    </div>
  )
}

/** Text with `$…$` spans typeset as math, matching the PDF; `\$` is a dollar sign. */
function RichText({ value }: { value: string }) {
  const parts: ReactNode[] = []
  const pattern = /(?<!\\)\$([^$\n]+?)(?<!\\)\$/g
  let cursor = 0
  for (const match of value.matchAll(pattern)) {
    parts.push(value.slice(cursor, match.index).replace(/\\\$/g, "$"))
    const html = katex.renderToString(match[1]!, { throwOnError: false, output: "mathml" })
    parts.push(<span key={match.index} dangerouslySetInnerHTML={{ __html: html }} />)
    cursor = match.index! + match[0].length
  }
  parts.push(value.slice(cursor).replace(/\\\$/g, "$"))
  return <>{parts}</>
}

function Problem({ entry, number }: { entry: Entry; number?: number }) {
  const title = entryText(entry, "title")
  const question = entryText(entry, "question")
  const solution = entryText(entry, "solution")
  return (
    <>
      <div style={{ whiteSpace: "pre-line" }}>
        <strong>Problem{number ? ` ${number}` : ""}{title ? ` (${title})` : ""}.</strong>{" "}
        {question ? <RichText value={question} /> : <Placeholder label="Write the question — click to fill in" />}
      </div>
      {solution ? <div style={{ marginTop: "0.5em", whiteSpace: "pre-line" }}><em>Solution.</em> <RichText value={solution} /></div> : null}
    </>
  )
}

/** Problems are numbered in document order, as in the PDF. */
export function problemNumberOf(children: unknown, id: unknown): number | undefined {
  if (!Array.isArray(children) || typeof id !== "string") return undefined
  let count = 0
  for (const node of children) {
    if (!node || typeof node !== "object") continue
    const record = node as Record<string, unknown>
    if (record.type === "entry" && entryKindOf(record) === "problem") {
      count += 1
      if (record.id === id) return count
    }
  }
  return undefined
}

export function EntryPreview({ entry, problemNumber }: { entry: Entry; problemNumber?: number }) {
  const kind = entryKindOf(entry)
  const boxed = kind === "problem" && entryVariantOf(entry) === "boxed"
  const style: CSSProperties = boxed ? { border: "1px solid color-mix(in srgb, currentColor 30%, transparent)", borderRadius: 4, padding: "0.7em 0.9em" } : {}
  let body: ReactNode
  switch (kind) {
    case "experience": body = <PositionLike entry={entry} title={entryText(entry, "role")} organization={entryText(entry, "organization")} />; break
    case "education": body = <PositionLike entry={entry} title={entryText(entry, "school")} organization={[entryText(entry, "degree"), entryText(entry, "field")].filter(Boolean).join(", ")} extra={[entryText(entry, "grade"), entryText(entry, "honors")]} />; break
    case "project": body = <PositionLike entry={entry} title={entryText(entry, "name")} organization={entryText(entry, "role")} />; break
    case "contact": body = <Contact entry={entry} />; break
    case "problem": body = <Problem entry={entry} number={problemNumber} />; break
  }
  return <div data-entry-kind={kind} style={style}>{body}</div>
}

export function EntryElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const problemNumber = problemNumberOf((props.editor as { children?: unknown } | undefined)?.children, element.id)
  return (
    <SlateElement {...props} className="entry" style={{ margin: "0.9em 0" }}>
      <div contentEditable={false}><EntryPreview entry={element} problemNumber={problemNumber} /></div>
      {props.children}
    </SlateElement>
  )
}
