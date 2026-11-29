import type { CSSProperties, ReactNode } from "react"
import katex from "katex"
import { SlateElement, type SlateElementProps } from "platejs/static"
import {
  ENTRY_KIND_DEFINITIONS,
  entryDateRange,
  entryKindOf,
  entryLinks,
  entryList,
  entryPairs,
  entryText,
  entryVariantOf,
} from "@underleaf/document-core/entry"
import { InvoicePage, ResumePage, STATIC_EDIT_KIT, type EntryEditKit } from "./entry-pages"

/**
 * The rendered look of a record block, shared by the editor (where clicking
 * it opens the edit card) and the static HTML export. Inline styles keep it
 * independent of the editor's CSS; colors use currentColor so it follows the
 * page's text color in both themes. The component kinds (figures, timeline)
 * take the document's accent through `--ul-accent`, which the page and the
 * print view both define.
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

const accent = "var(--ul-accent, currentColor)"
const rule = "var(--ul-rule, color-mix(in srgb, currentColor 22%, transparent))"
const keep: CSSProperties = { breakInside: "avoid" }

function Caption({ value }: { value: string }) {
  return value ? <div style={{ ...muted, fontSize: "0.85em", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: "0.6em" }}>{value}</div> : null
}

function Stats({ entry }: { entry: Entry }) {
  const figures = entryPairs(entry, "figures")
  const cards = entryVariantOf(entry) === "cards"
  if (!figures.length) return <Placeholder label="Key figures — click to add numbers" />
  return (
    <div style={keep}>
      <Caption value={entryText(entry, "title")} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: cards ? "0.6em" : 0 }}>
        {figures.map((figure, index) => (
          <div
            key={index}
            style={cards
              ? { flex: "1 1 0", minWidth: "7em", padding: "0.7em 0.9em", borderRadius: "var(--ul-radius, 4px)", background: "var(--ul-accent-soft, color-mix(in srgb, currentColor 8%, transparent))" }
              : { flex: "1 1 0", minWidth: "7em", padding: "0.1em 1em", borderLeft: index > 0 ? `0.75pt solid ${rule}` : undefined, paddingLeft: index > 0 ? "1em" : 0 }}
          >
            <div style={{ fontFamily: "var(--ul-heading-font, inherit)", fontSize: "2.1em", fontWeight: 700, lineHeight: 1.1, color: accent, fontVariantNumeric: "tabular-nums" }}>{figure.value || "—"}</div>
            {figure.label ? <div style={{ ...muted, fontSize: "0.88em", marginTop: "0.2em" }}>{figure.label}</div> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function Timeline({ entry }: { entry: Entry }) {
  const milestones = entryPairs(entry, "milestones")
  if (!milestones.length) return <Placeholder label="Timeline — click to add milestones" />
  const caption = <Caption value={entryText(entry, "title")} />
  if (entryVariantOf(entry) === "compact") {
    return (
      <div>
        {caption}
        {milestones.map((item, index) => (
          <div key={index} style={{ ...keep, display: "flex", gap: "1em", padding: "0.3em 0", borderTop: index > 0 ? `0.5pt solid ${rule}` : undefined }}>
            <div style={{ flex: "0 0 7.5em", fontWeight: 600, color: accent }}>{item.date}</div>
            <div style={{ flex: 1, whiteSpace: "pre-line" }}>{item.event}</div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div>
      {caption}
      <div style={{ position: "relative", marginLeft: "0.35em" }}>
        {milestones.map((item, index) => (
          <div key={index} style={{ ...keep, position: "relative", paddingLeft: "1.4em", paddingBottom: index < milestones.length - 1 ? "0.8em" : 0 }}>
            {/* The line runs from this dot's center to the next one's. */}
            {index < milestones.length - 1 ? <span style={{ position: "absolute", left: 0, top: "0.62em", bottom: "-0.62em", width: "1.5pt", marginLeft: "-0.75pt", background: accent }} /> : null}
            <span style={{ position: "absolute", left: "-0.325em", top: "0.3em", width: "0.65em", height: "0.65em", borderRadius: "50%", background: accent }} />
            <div style={{ fontSize: "0.85em", fontWeight: 600, color: accent, lineHeight: 1.3 }}>{item.date}</div>
            <div style={{ whiteSpace: "pre-line" }}>{item.event}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

const MEMO_ROWS = [["to", "To"], ["from", "From"], ["cc", "Cc"], ["date", "Date"], ["subject", "Subject"]] as const

function Memo({ entry }: { entry: Entry }) {
  const rows = MEMO_ROWS.filter(([key]) => entryText(entry, key))
  const heading = entryText(entry, "title")
  const boxed = entryVariantOf(entry) === "boxed"
  if (!rows.length && !heading) return <Placeholder label="Memo header — click to fill in" />
  return (
    <div style={{ ...keep, ...(boxed ? { border: `0.75pt solid ${rule}`, borderRadius: "var(--ul-radius, 4px)", padding: "0.9em 1.1em" } : { paddingBottom: "0.7em", borderBottom: "1.5pt solid currentColor" }) }}>
      {heading ? <div style={{ fontFamily: "var(--ul-heading-font, inherit)", fontSize: "1.5em", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "0.5em" }}>{heading}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "1.2em", rowGap: "0.2em" }}>
        {rows.map(([key, label]) => (
          <div key={key} style={{ display: "contents" }}>
            <div style={{ fontWeight: 700 }}>{label}:</div>
            <div style={key === "subject" ? { fontWeight: 600 } : undefined}>{entryText(entry, key)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Signatures({ entry }: { entry: Entry }) {
  const signers = entryPairs(entry, "signers")
  const stacked = entryVariantOf(entry) === "stacked"
  const dateLine = entry.dateLine === true
  const rows = signers.length ? signers : [{ name: "", role: "" }]
  const line: CSSProperties = { borderTop: "0.75pt solid currentColor", paddingTop: "0.3em" }
  return (
    <div style={keep}>
      <Caption value={entryText(entry, "title")} />
      <div style={{ display: "flex", flexWrap: "wrap", columnGap: "2.5em", rowGap: "1.6em", flexDirection: stacked ? "column" : "row" }}>
        {rows.map((signer, index) => (
          <div key={index} style={{ flex: stacked ? "none" : "1 1 0", minWidth: "12em", width: stacked ? "60%" : undefined }}>
            <div style={{ height: "2.8em" }} />
            <div style={line}>
              {signer.name ? <div style={{ fontWeight: 600 }}>{signer.name}</div> : <Placeholder label="Signature — click to add signers" />}
              {signer.role ? <div style={{ ...muted, fontSize: "0.9em" }}>{signer.role}</div> : null}
            </div>
            {dateLine ? <div style={{ ...line, marginTop: "1.8em", width: "60%", ...muted, fontSize: "0.9em" }}>Date</div> : null}
          </div>
        ))}
      </div>
    </div>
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

/** One record block's look. `edit` (editor only) makes the whole-page kinds editable in place. */
export function EntryPreview({ entry, problemNumber, edit = STATIC_EDIT_KIT }: { entry: Entry; problemNumber?: number; edit?: EntryEditKit }) {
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
    case "stats": body = <Stats entry={entry} />; break
    case "timeline": body = <Timeline entry={entry} />; break
    case "memo": body = <Memo entry={entry} />; break
    case "signature": body = <Signatures entry={entry} />; break
    case "resume": body = <ResumePage entry={entry} kit={edit} />; break
    case "invoice": body = <InvoicePage entry={entry} kit={edit} />; break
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
