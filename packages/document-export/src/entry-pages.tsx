import type { CSSProperties, ReactNode } from "react"

/**
 * Whole-page record blocks: a resume and an invoice. One renderer serves the
 * PDF and the editor. In print every piece of text is plain; in the editor an
 * edit kit turns each piece into a field edited in place on the page, shows
 * placeholders for empty ones, and adds the small add/remove controls.
 */

export type EditPath = readonly (string | number)[]

export interface EditTextOptions {
  placeholder?: string
  /** Enter inserts a line break instead of finishing the field. */
  multiline?: boolean
  style?: CSSProperties
  /** Enter in a list item: add the next item. */
  onEnter?: () => void
  /** Backspace in an empty list item: remove it. */
  onEmptyBackspace?: () => void
  /** Shown in place of the text while it is not being edited (typeset math); clicking it edits the text. */
  display?: ReactNode
  /** The field holds a plain non-negative number; anything else typed is dropped when it is saved. */
  numeric?: boolean
}

export interface EntryEditKit {
  readonly editing: boolean
  /** The text at `path`, editable in the editor. */
  text(path: EditPath, value: string, options?: EditTextOptions): ReactNode
  /**
   * An image stored as a data URL at `path`: in print the image, in the editor
   * the image (click to replace, with a remove control) or a control to choose one.
   */
  image(path: EditPath, value: string | undefined, options: { label: string; style?: CSSProperties }): ReactNode
  /** A button that appends `item` to the list at `path` (editor only). */
  add(path: EditPath, item: unknown, label: string): ReactNode
  /** A control that removes the list item at `path` (editor only). */
  remove(path: EditPath, label: string): ReactNode
  /** Insert `item` at `index` of the list at `path` and put the caret in `focus` (a path inside it). */
  insert(path: EditPath, index: number, item: unknown, focus?: EditPath): void
  removeAt(path: EditPath): void
}

/** The kit for print and static HTML: text as is, empty text and controls omitted. */
export const STATIC_EDIT_KIT: EntryEditKit = {
  editing: false,
  text: (_path, value, options) => (value ? (options?.style ? <span style={options.style}>{value}</span> : value) : null),
  image: (_path, value, options) => (value ? <img src={value} alt="" style={options.style} /> : null),
  add: () => null,
  remove: () => null,
  insert: () => undefined,
  removeAt: () => undefined,
}

type Entry = Readonly<Record<string, unknown>>
type Row = Record<string, unknown>

const str = (value: unknown) => (typeof value === "string" ? value : "")
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => !!item && typeof item === "object") : [])
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(str) : [])

const between: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "1em" }
const muted: CSSProperties = { opacity: 0.65 }

// ---------------------------------------------------------------------------
// Resume: the single-column LaTeX resume layout (small-caps name and ruled
// section titles, bold/italic two-row entries with right-aligned dates).

type SectionStyle = "education" | "projects" | "experience"

function sectionStyle(title: string): SectionStyle {
  if (/educat|school|degree/i.test(title)) return "education"
  if (/project|portfolio/i.test(title)) return "projects"
  return "experience"
}

const ENTRY_PLACEHOLDERS: Record<SectionStyle, { title: string; titleRight: string; subtitle: string; subtitleRight: string; tags: string }> = {
  education: { title: "University", titleRight: "City, State", subtitle: "Degree and major", subtitleRight: "Aug. 2020 – May 2024", tags: "" },
  experience: { title: "Role", titleRight: "June 2024 – Present", subtitle: "Organization", subtitleRight: "City, State", tags: "" },
  projects: { title: "Project", titleRight: "2024", subtitle: "", subtitleRight: "", tags: "Technologies" },
}

/** A contact item as a link: an email gets mailto:, a web address https://; a phone number stays text. */
export function contactHref(label: string, url: string): string {
  // Only web, mail and phone links: a `file:`, `underleaf:` or `javascript:` address is printed as text, never a live link.
  if (url) return /^(https?:|mailto:|tel:)/i.test(url.trim()) ? url.trim() : ""
  const text = label.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return `mailto:${text}`
  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(text) && !/^[\d\s.()+-]+$/.test(text)) return /^https?:/i.test(text) ? text : `https://${text}`
  return ""
}

function Bullets({ kit, path, items }: { kit: EntryEditKit; path: EditPath; items: string[] }) {
  const shown = kit.editing ? items : items.filter((item) => item.trim())
  if (!shown.length) return null
  return (
    <ul style={{ margin: "0.15em 0 0", paddingLeft: "1.35em", listStyleType: "disc", fontSize: "0.91em" }}>
      {shown.map((item, index) => (
        <li key={index} style={{ margin: "0.05em 0" }}>
          {kit.text([...path, index], item, {
            placeholder: "What you did and what it achieved",
            onEnter: () => kit.insert(path, index + 1, "", [...path, index + 1]),
            onEmptyBackspace: () => kit.removeAt([...path, index]),
          })}
        </li>
      ))}
    </ul>
  )
}

function ResumeEntry({ kit, path, entry, style }: { kit: EntryEditKit; path: EditPath; entry: Row; style: SectionStyle }) {
  const ph = ENTRY_PLACEHOLDERS[style]
  const tags = str(entry.tags)
  const project = style === "projects" || tags !== ""
  const subtitle = str(entry.subtitle)
  const subtitleRight = str(entry.subtitleRight)
  const bullets = strings(entry.bullets)
  return (
    <div style={{ position: "relative", margin: "0.3em 0 0", breakInside: "avoid" }}>
      {kit.remove(path, "entry")}
      <div style={{ ...between, fontSize: project ? "0.91em" : undefined }}>
        <div>
          <strong>{kit.text([...path, "title"], str(entry.title), { placeholder: ph.title })}</strong>
          {project && (tags || kit.editing) ? <><span style={{ ...muted, padding: "0 0.35em" }}>|</span><em>{kit.text([...path, "tags"], tags, { placeholder: ph.tags || "Technologies" })}</em></> : null}
        </div>
        <div style={{ whiteSpace: "nowrap" }}>{kit.text([...path, "titleRight"], str(entry.titleRight), { placeholder: ph.titleRight })}</div>
      </div>
      {!project && (subtitle || subtitleRight || kit.editing) ? (
        <div style={{ ...between, fontSize: "0.91em", fontStyle: "italic" }}>
          <div>{kit.text([...path, "subtitle"], subtitle, { placeholder: ph.subtitle })}</div>
          <div style={{ whiteSpace: "nowrap" }}>{kit.text([...path, "subtitleRight"], subtitleRight, { placeholder: ph.subtitleRight })}</div>
        </div>
      ) : null}
      <Bullets kit={kit} path={[...path, "bullets"]} items={bullets} />
      {kit.editing && bullets.length === 0 ? <div data-edit-row="">{kit.add([...path, "bullets"], "", "Bullet")}</div> : null}
    </div>
  )
}

function ResumeSection({ kit, index, section }: { kit: EntryEditKit; index: number; section: Row }) {
  const path = ["sections", index] as const
  const title = str(section.title)
  const entries = rows(section.entries)
  const lines = rows(section.lines)
  const style = sectionStyle(title)
  // In print, an entry or skill line with nothing filled in is left out.
  const filled = (row: Row) => kit.editing || Object.entries(row).some(([key, value]) => key !== "label" && (typeof value === "string" ? value.trim() : strings(value).some((item) => item.trim())))
  return (
    <section style={{ position: "relative", marginTop: "0.7em" }}>
      {kit.remove(path, "section")}
      <div style={{ fontVariant: "small-caps", fontSize: "1.09em", letterSpacing: "0.02em", borderBottom: "0.6pt solid var(--ul-rule-strong, currentColor)", paddingBottom: "0.08em", marginBottom: "0.2em", breakAfter: "avoid" }}>
        {kit.text([...path, "title"], title, { placeholder: "Section" })}
      </div>
      <div style={{ paddingLeft: "0.15in" }}>
        {entries.map((entry, entryIndex) => filled(entry) ? <ResumeEntry key={entryIndex} kit={kit} path={[...path, "entries", entryIndex]} entry={entry} style={style} /> : null)}
        {lines.length ? (
          <div style={{ fontSize: "0.91em", marginTop: "0.2em" }}>
            {lines.map((line, lineIndex) => !filled(line) ? null : (
              <div key={lineIndex} style={{ position: "relative" }}>
                {kit.remove([...path, "lines", lineIndex], "line")}
                <strong>{kit.text([...path, "lines", lineIndex, "label"], str(line.label), { placeholder: "Category" })}</strong>: {kit.text([...path, "lines", lineIndex, "value"], str(line.value), { placeholder: "Items, separated by commas" })}
              </div>
            ))}
          </div>
        ) : null}
        {/* The page view hides the row while the block is not being edited: a `display` of its own would win over that. */}
        {kit.editing ? (
          <div data-edit-row="">
            <div style={{ display: "flex", gap: "0.4em", marginTop: "0.25em" }}>
              {lines.length === 0 ? kit.add([...path, "entries"], style === "experience" || style === "projects" ? { bullets: [""] } : {}, "Entry") : null}
              {entries.length === 0 ? kit.add([...path, "lines"], {}, "Line") : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}

export function ResumePage({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const contacts = rows(entry.links)
  const sections = rows(entry.sections)
  return (
    <div data-entry-page="resume" style={{ lineHeight: 1.22 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "2.26em", fontWeight: 700, fontVariant: "small-caps", lineHeight: 1.1 }}>
          {kit.text(["name"], str(entry.name), { placeholder: "Your Name" })}
        </div>
        <div style={{ fontSize: "0.91em", marginTop: "0.3em" }}>
          {contacts.map((contact, index) => {
            const label = str(contact.label)
            const href = contactHref(label, str(contact.url))
            const text = kit.text(["links", index, "label"], label, { placeholder: "email, phone or link" })
            if (!text) return null
            return (
              <span key={index} style={{ position: "relative" }}>
                {index > 0 ? <span style={{ padding: "0 0.45em" }}>|</span> : null}
                {href && !kit.editing ? <a href={href} style={{ color: "inherit", textDecoration: "underline" }}>{text}</a> : <span style={href ? { textDecoration: "underline" } : undefined}>{text}</span>}
                {kit.remove(["links", index], "contact")}
              </span>
            )
          })}
          {kit.editing ? <span data-edit-row="" style={{ marginLeft: "0.5em" }}>{kit.add(["links"], { label: "", url: "" }, "Contact")}</span> : null}
        </div>
      </div>
      {sections.map((section, index) => <ResumeSection key={index} kit={kit} index={index} section={section} />)}
      {kit.editing ? <div data-edit-row="" style={{ marginTop: "0.6em" }}>{kit.add(["sections"], { title: "", entries: [{ bullets: [""] }] }, "Section")}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Cover page: a page of its own, set like the PDF's cover (centered, minimal or
// academic). It fills the page's text area (`--ul-content-h`, set by the page
// view), so whatever follows starts on the next page.

export function CoverPage({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const variant = str(entry.variant)
  const centered = variant === "" || variant === "centered"
  const title = str(entry.title).trim()
  const text = (key: string, placeholder: string, style?: CSSProperties) => {
    const value = str(entry[key]).trim()
    if (!value && !kit.editing) return null
    return <div data-empty-part={value ? undefined : ""} style={style}>{kit.text([key], value, { placeholder })}</div>
  }
  const date = text("date", "Date", { opacity: 0.65 })
  const logoControl = kit.image(["logo"], str(entry.logo) || undefined, { label: "logo", style: { display: "block", maxWidth: "60mm", maxHeight: "30mm", objectFit: "contain", margin: centered ? "0 auto 8mm" : "0 0 8mm" } })
  return (
    <div
      data-entry-page="cover"
      style={{ minHeight: "calc(var(--ul-content-h, 240mm) - 1px)", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: centered ? "center" : "stretch", textAlign: centered ? "center" : "left" }}
    >
      {logoControl ? <div style={{ display: "flex", justifyContent: centered ? "center" : "flex-start", width: "100%" }}>{logoControl}</div> : null}
      <div style={{ fontFamily: "var(--ul-heading-font, inherit)", color: "var(--ul-heading, inherit)", fontSize: variant === "minimal" ? "3em" : "2.6em", fontWeight: "var(--ul-heading-weight, 700)" as CSSProperties["fontWeight"], lineHeight: 1.12 }}>
        {kit.editing ? kit.text(["title"], title, { placeholder: "Untitled" }) : title || "Untitled"}
      </div>
      {text("subject", "Subject or subtitle", { fontSize: "1.15em", marginTop: "0.6em", opacity: 0.65 })}
      <div style={{ width: centered ? "60%" : "40%", borderTop: "1pt solid var(--ul-rule-strong, var(--ul-ink, currentColor))", margin: "1.6em 0" }} />
      {text("author", "Author", { fontSize: "1.1em" })}
      {text("college", "University or organization", { fontSize: "1.2em", fontWeight: 600 })}
      {text("registrationNumber", "Registration or ID number", { opacity: 0.65 })}
      {/* Pushed to the foot of the page; the continuous view, with no page, keeps it under the rest (page-view/sheet-css.ts). */}
      {date ? <div data-cover-date="" data-empty-part={str(entry.date).trim() ? undefined : ""} style={{ marginTop: "auto", paddingTop: "3em" }}>{date}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Invoice.

/**
 * Digits with one `.` for the decimal point, from a number written with either separator: `1,234.56` and
 * `1.234,56` are both 1234.56, `12,50` is 12.50 (a lone comma before three digits, `1,234`, groups thousands).
 */
function decimalDigits(text: string): string {
  const kept = text.replace(/[^\d.,]/g, "")
  const lastDot = kept.lastIndexOf(".")
  const lastComma = kept.lastIndexOf(",")
  let decimal: "." | "," | undefined
  if (lastDot >= 0 && lastComma >= 0) decimal = lastDot > lastComma ? "." : ","
  else if (lastComma >= 0) decimal = kept.indexOf(",") === lastComma && !/^\d{3}$/.test(kept.slice(lastComma + 1)) ? "," : undefined
  else if (lastDot >= 0) decimal = "."
  if (!decimal) return kept.replace(/[.,]/g, "")
  const at = decimal === "." ? (lastComma >= 0 ? lastDot : kept.indexOf(".")) : lastComma
  const whole = kept.slice(0, at).replace(/[.,]/g, "")
  const fraction = kept.slice(at + 1).replace(/[.,]/g, "")
  return `${whole}.${fraction}`
}

/** The number an amount or quantity holds, however it is written: `€1.234,56`, `1e3`, `-5`, `(100)` (negative). */
export function parseAmount(value: string): number {
  const text = value.trim()
  const scientific = /^[+-]?(?:\d+\.?\d*|\.\d+)e[+-]?\d+$/i.exec(text.replace(/\s/g, ""))
  if (scientific) {
    const number = Number(scientific[0])
    return Number.isFinite(number) ? number : 0
  }
  const negative = /^\(.*\)$/.test(text) || /^[^\d]*[-\u2212]/.test(text)
  const number = Number.parseFloat(decimalDigits(text))
  if (!Number.isFinite(number)) return 0
  return negative ? -number : number
}

export function formatAmount(value: number, currency: string): string {
  const formatted = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value))
  return `${value < 0 ? "-" : ""}${currency}${formatted}`
}

/** Keeps the plain number typed into a numeric field, with a `.` for its decimal point (`12,50` is kept as `12.50`). */
export function cleanNumberText(text: string): string {
  return decimalDigits(text)
}

/** Subtotal, tax and total of an invoice's line items. */
export function invoiceTotals(entry: Entry): { subtotal: number; tax: number; total: number; rate: number } {
  const subtotal = rows(entry.items).reduce((sum, item) => sum + parseAmount(str(item.quantity) || "1") * parseAmount(str(item.price)), 0)
  const rate = parseAmount(str(entry.taxRate))
  const tax = Math.round(subtotal * rate) / 100
  return { subtotal, tax, total: subtotal + tax, rate }
}

const label: CSSProperties = { fontSize: "0.78em", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.6, marginBottom: "0.2em" }
const accent = "var(--ul-accent, currentColor)"
const rule = "var(--ul-rule, color-mix(in srgb, currentColor 22%, transparent))"
const cell: CSSProperties = { padding: "0.45em 0.5em", borderBottom: `0.5pt solid ${rule}`, verticalAlign: "top" }
const num: CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }

export function InvoicePage({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const currency = str(entry.currency)
  const items = rows(entry.items)
  const { subtotal, tax, total, rate } = invoiceTotals(entry)
  const money = (value: number) => formatAmount(value, currency)
  const number = str(entry.number)
  const issued = str(entry.issued)
  const due = str(entry.due)
  const notes = str(entry.notes)
  return (
    <div data-entry-page="invoice">
      <div style={{ ...between, alignItems: "flex-start" }}>
        <div>
          <div style={{ fontFamily: "var(--ul-heading-font, inherit)", fontSize: "2.2em", fontWeight: 700, color: accent, lineHeight: 1.05 }}>
            {kit.text(["title"], str(entry.title), { placeholder: "Invoice" })}
          </div>
          {number || kit.editing ? <div data-empty-part={number ? undefined : ""} style={{ ...muted, marginTop: "0.3em" }}>No. {kit.text(["number"], number, { placeholder: "0001" })}</div> : null}
        </div>
        <div style={{ textAlign: "right", whiteSpace: "pre-line", maxWidth: "50%" }}>
          {kit.text(["from"], str(entry.from), { placeholder: "Your name or business\nAddress\nEmail", multiline: true })}
        </div>
      </div>

      <div style={{ ...between, alignItems: "flex-start", margin: "2em 0 1.4em" }}>
        {str(entry.billTo) || kit.editing ? (
          <div data-empty-part={str(entry.billTo) ? undefined : ""} style={{ maxWidth: "55%" }}>
            <div style={label}>Bill to</div>
            <div style={{ whiteSpace: "pre-line" }}>{kit.text(["billTo"], str(entry.billTo), { placeholder: "Client name\nAddress", multiline: true })}</div>
          </div>
        ) : <div />}
        <div style={{ display: "grid", gridTemplateColumns: "auto auto", columnGap: "1.2em", rowGap: "0.15em", textAlign: "right" }}>
          {issued || kit.editing ? <><span style={muted}>Issued</span><span>{kit.text(["issued"], issued, { placeholder: "1 Jan 2027" })}</span></> : null}
          {due || kit.editing ? <><span style={muted}>Due</span><span>{kit.text(["due"], due, { placeholder: "31 Jan 2027" })}</span></> : null}
        </div>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse" }} data-styled="">
        <thead>
          <tr>
            {["Description", "Qty", "Unit price", "Amount"].map((heading, index) => (
              <th key={heading} style={{ ...label, padding: "0 0.5em 0.4em", marginBottom: 0, textAlign: index === 0 ? "left" : "right", borderBottom: `1.2pt solid ${accent}` }}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const quantity = str(item.quantity)
            const price = str(item.price)
            return (
              <tr key={index} style={{ breakInside: "avoid" }}>
                <td style={{ ...cell, position: "relative" }}>
                  {kit.remove(["items", index], "item")}
                  {kit.text(["items", index, "description"], str(item.description), { placeholder: "Item or service" })}
                </td>
                <td style={{ ...num, width: "4em" }}>{kit.text(["items", index, "quantity"], quantity, { placeholder: "1" })}</td>
                <td style={{ ...num, width: "7em" }}>{kit.editing
                  // Shown formatted as print sets it ("$1,200.00"); the raw amount while it is edited.
                  ? kit.text(["items", index, "price"], price, { placeholder: `${currency}0.00`, display: price ? money(parseAmount(price)) : undefined })
                  : price ? money(parseAmount(price)) : null}</td>
                <td style={{ ...num, width: "7em" }}>{money(parseAmount(quantity || "1") * parseAmount(price))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {kit.editing ? <div data-edit-row="" style={{ marginTop: "0.4em" }}>{kit.add(["items"], {}, "Item")}</div> : null}

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1em" }}>
        <div style={{ minWidth: "45%", fontVariantNumeric: "tabular-nums" }}>
          <div style={{ ...between, padding: "0.2em 0.5em" }}><span style={muted}>Subtotal</span><span>{money(subtotal)}</span></div>
          {rate || kit.editing ? (
            <div data-empty-part={rate ? undefined : ""} style={{ ...between, padding: "0.2em 0.5em" }}>
              <span style={muted}>Tax ({kit.text(["taxRate"], str(entry.taxRate), { placeholder: "0", numeric: true })}{str(entry.taxRate).trim().endsWith("%") ? "" : "%"})</span>
              <span>{money(tax)}</span>
            </div>
          ) : null}
          <div style={{ ...between, padding: "0.45em 0.5em 0", marginTop: "0.3em", borderTop: `1.2pt solid ${accent}`, fontWeight: 700, fontSize: "1.2em" }}>
            <span>Total</span><span style={{ color: accent }}>{money(total)}</span>
          </div>
          {kit.editing ? <div data-edit-row="" style={{ ...muted, fontSize: "0.8em", textAlign: "right", marginTop: "0.4em" }}>Currency: {kit.text(["currency"], currency, { placeholder: "$" })}</div> : null}
        </div>
      </div>

      {notes || kit.editing ? (
        <div data-empty-part={notes ? undefined : ""} style={{ marginTop: "2.4em", whiteSpace: "pre-line" }}>
          <div style={label}>Notes</div>
          {kit.text(["notes"], notes, { placeholder: "Payment terms, bank details, thanks", multiline: true })}
        </div>
      ) : null}
    </div>
  )
}
