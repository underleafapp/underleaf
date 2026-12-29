import type { CSSProperties, ReactNode } from "react"
import katex from "katex"
import { SlateElement, type SlateElementProps } from "platejs/static"
import {
  entryKindOf,
  entryPairs,
  entrySigners,
  entryText,
  entryVariantOf,
} from "@underleaf/document-core/entry"
import { CoverPage, InvoicePage, ResumePage, STATIC_EDIT_KIT, type EntryEditKit } from "./entry-pages"

/**
 * The rendered look of a record block, shared by the editor (where its text
 * is edited in place, or in a card beside it) and the static HTML export. Inline styles keep it
 * independent of the editor's CSS; colors use currentColor so it follows the
 * page's text color in both themes. The component kinds (figures, timeline)
 * take the document's accent through `--ul-accent`, which the page and the
 * print view both define.
 */

type Entry = Readonly<Record<string, unknown>>

const muted: CSSProperties = { opacity: 0.65 }

function Placeholder({ label }: { label: string }) {
  // An editor hint: print leaves it out (`data-underleaf-ui`).
  return <span data-underleaf-ui="" data-underleaf-hint="" style={{ opacity: 0.4, fontStyle: "italic" }}>{label}</span>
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

function Problem({ entry, number, kit }: { entry: Entry; number?: number; kit: EntryEditKit }) {
  const title = entryText(entry, "title")
  const question = entryText(entry, "question")
  const solution = entryText(entry, "solution")
  if (kit.editing) {
    // Edited where it prints: the math shows typeset until its text is clicked.
    return (
      <>
        <div>
          <strong>Problem{number ? ` ${number}` : ""}{title ? <> ({kit.text(["title"], title, { placeholder: "Title" })})</> : null}.</strong>{" "}
          {kit.text(["question"], question, { placeholder: "Write the question; $x^2$ is math", multiline: true, display: <span style={{ whiteSpace: "pre-line" }}><RichText value={question} /></span> })}
        </div>
        {solution ? (
          <div style={{ marginTop: "0.5em" }}><em>Solution.</em> {kit.text(["solution"], solution, { placeholder: "Write the solution", multiline: true, display: <span style={{ whiteSpace: "pre-line" }}><RichText value={solution} /></span> })}</div>
        ) : null}
      </>
    )
  }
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

const captionStyle: CSSProperties = { ...muted, fontSize: "0.9em", fontWeight: 600, marginBottom: "0.6em" }

/** The optional caption above a component block. Shown while editing only once it has text; the hover bar adds one. */
function Caption({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const value = entryText(entry, "title")
  return value ? <div style={captionStyle}>{kit.text(["title"], value, { placeholder: "Caption" })}</div> : null
}

type PairRow = { row: Record<string, string>; index: number }

/**
 * The rows of a pairs field. In print, only the filled ones. In the editor,
 * every stored row (so each field writes to its own place in the list), and
 * one blank row when there are none, to type into.
 */
function pairRows(entry: Entry, field: string, kit: EntryEditKit): PairRow[] {
  if (!kit.editing) return entryPairs(entry, field).map((row, index) => ({ row, index }))
  const stored = Array.isArray(entry[field]) ? entry[field] as unknown[] : []
  const list = stored.length ? stored : [{}]
  return list.map((item, index) => {
    const record = item && typeof item === "object" ? item as Record<string, unknown> : {}
    return { row: Object.fromEntries(Object.entries(record).filter(([, value]) => typeof value === "string")) as Record<string, string>, index }
  })
}

/** A pair's text, editable in the editor. */
function pairText(kit: EntryEditKit, field: string, index: number, key: string, value: string | undefined, placeholder: string, style?: CSSProperties): ReactNode {
  return kit.text([field, index, key], value ?? "", { placeholder, style })
}

/** The list's add control under the rows, editor only. */
function AddRow({ kit, field, label }: { kit: EntryEditKit; field: string; label: string }) {
  return kit.editing ? <div data-edit-row="" style={{ marginTop: "0.4em" }}>{kit.add([field], {}, label)}</div> : null
}

function Stats({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const figures = pairRows(entry, "figures", kit)
  const cards = entryVariantOf(entry) === "cards"
  // Let long captions wrap before pushing the fourth figure onto a row of
  // its own. The intrinsic minimum still protects each unbreakable value.
  const quartet = !cards && figures.length === 4
  if (!figures.length) return <Placeholder label="Key figures — click to add numbers" />
  return (
    <div style={keep}>
      <Caption entry={entry} kit={kit} />
      {/* Tiles size to their value (which never breaks across lines), share a row, and wrap as whole tiles. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: cards ? "0.75em" : "0.75em 0", lineHeight: 1.25 }}>
        {figures.map(({ row: figure, index }) => (
          <div
            key={index}
            style={{
              position: "relative",
              flex: quartet ? "1 1 8em" : "1 1 auto",
              minWidth: quartet ? "auto" : "8em",
              display: "flex",
              flexDirection: "column",
              justifyContent: "flex-start",
              gap: "0.35em",
              ...(cards
                ? { padding: "0.9em 1.1em", borderRadius: "var(--ul-radius, 6px)", background: "var(--ul-accent-soft, color-mix(in srgb, currentColor 6%, transparent))", boxShadow: `inset 0 0 0 0.5pt ${rule}` }
                : { padding: quartet ? "0.15em 0.65em" : "0.15em 1.2em", borderLeft: index > 0 ? `0.75pt solid ${rule}` : undefined, paddingLeft: index === 0 ? 0 : quartet ? "0.65em" : "1.2em" }),
            }}
          >
            {kit.editing && figures.length > 1 ? kit.remove(["figures", index], "figure") : null}
            <div style={{ fontFamily: "var(--ul-heading-font, inherit)", fontSize: "1.75em", fontWeight: 700, lineHeight: 1.1, color: accent, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {kit.editing ? pairText(kit, "figures", index, "value", figure.value, "42%") : figure.value || "—"}
            </div>
            {figure.label || kit.editing ? <div data-empty-part={figure.label ? undefined : ""} style={{ ...muted, fontSize: "0.85em", lineHeight: 1.3 }}>{pairText(kit, "figures", index, "label", figure.label, "Label")}</div> : null}
          </div>
        ))}
      </div>
      <AddRow kit={kit} field="figures" label="Figure" />
    </div>
  )
}

function Timeline({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const milestones = pairRows(entry, "milestones", kit)
  if (!milestones.length) return <Placeholder label="Timeline — click to add milestones" />
  const caption = <Caption entry={entry} kit={kit} />
  const date = (item: PairRow) => pairText(kit, "milestones", item.index, "date", item.row.date, "Date")
  const event = (item: PairRow) => pairText(kit, "milestones", item.index, "event", item.row.event, "Milestone", { whiteSpace: "pre-line" })
  const remove = (item: PairRow) => kit.editing && milestones.length > 1 ? kit.remove(["milestones", item.index], "milestone") : null
  if (entryVariantOf(entry) === "compact") {
    return (
      <div>
        {caption}
        {milestones.map((item, index) => (
          <div key={item.index} style={{ ...keep, position: "relative", display: "flex", gap: "1em", padding: "0.3em 0", borderTop: index > 0 ? `0.5pt solid ${rule}` : undefined }}>
            {remove(item)}
            <div style={{ flex: "0 0 7.5em", fontWeight: 600, color: accent }}>{date(item)}</div>
            <div style={{ flex: 1, whiteSpace: "pre-line" }}>{event(item)}</div>
          </div>
        ))}
        <AddRow kit={kit} field="milestones" label="Milestone" />
      </div>
    )
  }
  return (
    <div>
      {caption}
      <div style={{ position: "relative", marginLeft: "0.35em" }}>
        {milestones.map((item, index) => (
          <div key={item.index} style={{ ...keep, position: "relative", paddingLeft: "1.4em", paddingBottom: index < milestones.length - 1 ? "0.8em" : 0 }}>
            {/* The line runs from this dot's center to the next one's. */}
            {index < milestones.length - 1 ? <span style={{ position: "absolute", left: 0, top: "0.62em", bottom: "-0.62em", width: "1.5pt", marginLeft: "-0.75pt", background: accent }} /> : null}
            <span style={{ position: "absolute", left: "-0.325em", top: "0.3em", width: "0.65em", height: "0.65em", borderRadius: "50%", background: accent }} />
            {remove(item)}
            <div style={{ fontSize: "0.85em", fontWeight: 600, color: accent, lineHeight: 1.3 }}>{date(item)}</div>
            <div style={{ whiteSpace: "pre-line" }}>{event(item)}</div>
          </div>
        ))}
      </div>
      <AddRow kit={kit} field="milestones" label="Milestone" />
    </div>
  )
}

const MEMO_ROWS = [["to", "To", "All staff"], ["from", "From", "Your name"], ["cc", "Cc", ""], ["date", "Date", "Date"], ["subject", "Subject", "Subject"]] as const

function Memo({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  // While editing, the rows a memo needs show even when empty; Cc only once it is filled in.
  const rows = MEMO_ROWS.filter(([key]) => entryText(entry, key) || (kit.editing && key !== "cc"))
  const heading = entryText(entry, "title")
  const boxed = entryVariantOf(entry) === "boxed"
  if (!rows.length && !heading) return <Placeholder label="Memo header — click to fill in" />
  return (
    <div style={{ ...keep, ...(boxed ? { border: `0.75pt solid ${rule}`, borderRadius: "var(--ul-radius, 4px)", padding: "0.9em 1.1em" } : { paddingBottom: "0.7em", borderBottom: "1.5pt solid var(--ul-rule-strong, currentColor)" }) }}>
      {heading || kit.editing ? <div data-empty-part={heading ? undefined : ""} style={{ fontFamily: "var(--ul-heading-font, inherit)", fontSize: "1.5em", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "0.5em" }}>{kit.text(["title"], heading, { placeholder: "Memorandum" })}</div> : null}
      {/* minmax(0, 1fr) and overflow-wrap: a long To or Subject wraps inside the page instead of running off it. */}
      <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", columnGap: "1.2em", rowGap: "0.2em" }}>
        {rows.map(([key, label, placeholder]) => (
          <div key={key} style={{ display: "contents" }}>
            <div style={{ fontWeight: 700 }}>{label}:</div>
            <div style={{ minWidth: 0, overflowWrap: "anywhere", ...(key === "subject" ? { fontWeight: 600 } : {}) }}>{kit.text([key], entryText(entry, key), { placeholder })}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

const signatureImage: CSSProperties = { display: "block", maxWidth: "min(100%, 16em)", maxHeight: "3.4em", objectFit: "contain", objectPosition: "left bottom" }

function Signatures({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  // Print keeps a signer who has only an image; the editor lists every stored row.
  const signers = kit.editing
    ? pairRows(entry, "signers", kit)
    : entrySigners(entry).map((row, index) => ({ row: { ...row } as Record<string, string>, index }))
  const stacked = entryVariantOf(entry) === "stacked"
  const dateLine = entry.dateLine === true
  const shown = signers.length ? signers : [{ row: { name: "", role: "" } as Record<string, string>, index: 0 }]
  const line: CSSProperties = { borderTop: "0.75pt solid var(--ul-rule-strong, currentColor)", paddingTop: "0.3em" }
  return (
    <div style={keep}>
      <Caption entry={entry} kit={kit} />
      <div style={{ display: "flex", flexWrap: "wrap", columnGap: "2.5em", rowGap: "1.6em", flexDirection: stacked ? "column" : "row" }}>
        {shown.map(({ row: signer, index }) => (
          <div key={index} style={{ position: "relative", flex: stacked ? "none" : "1 1 0", minWidth: "12em", width: stacked ? "60%" : undefined }}>
            {/* The remove control sits in the signer's top-right corner: the usual spot, left of the row, is the block's drag handle for the first signer. */}
            {kit.editing && shown.length > 1 ? <div style={{ position: "absolute", top: 0, right: 0, width: 0, zIndex: 1 }}>{kit.remove(["signers", index], "signer")}</div> : null}
            {/* The signature sits on the line, rising into the space above it as a handwritten one would. */}
            <div style={{ height: "2.8em", display: "flex", alignItems: "flex-end" }}>
              {kit.image(["signers", index, "image"], signer.image, { label: "signature image", style: signatureImage })}
            </div>
            <div style={line}>
              {kit.editing
                ? <div style={{ fontWeight: 600 }}>{pairText(kit, "signers", index, "name", signer.name, "Name")}</div>
                : signer.name ? <div style={{ fontWeight: 600 }}>{signer.name}</div> : signer.image ? null : <Placeholder label="Signature — click to add signers" />}
              {signer.role || kit.editing ? <div data-empty-part={signer.role ? undefined : ""} style={{ ...muted, fontSize: "0.9em" }}>{pairText(kit, "signers", index, "role", signer.role, "Title")}</div> : null}
            </div>
            {dateLine ? <div style={{ ...line, marginTop: "1.8em", width: "60%", ...muted, fontSize: "0.9em" }}>Date</div> : null}
          </div>
        ))}
      </div>
      <AddRow kit={kit} field="signers" label="Signer" />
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
    case "problem": body = <Problem entry={entry} number={problemNumber} kit={edit} />; break
    case "stats": body = <Stats entry={entry} kit={edit} />; break
    case "timeline": body = <Timeline entry={entry} kit={edit} />; break
    case "memo": body = <Memo entry={entry} kit={edit} />; break
    case "signature": body = <Signatures entry={entry} kit={edit} />; break
    case "resume": body = <ResumePage entry={entry} kit={edit} />; break
    case "invoice": body = <InvoicePage entry={entry} kit={edit} />; break
    case "cover": body = <CoverPage entry={entry} kit={edit} />; break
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
