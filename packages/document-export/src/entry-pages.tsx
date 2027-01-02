import type { CSSProperties, ReactNode } from "react"

/**
 * The edit kit shared by record blocks in the editor and static exports.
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
const str = (value: unknown) => (typeof value === "string" ? value : "")
// Cover page: a page of its own, set like the PDF's cover (centered, minimal or
// academic). It fills the page's text area (`--ul-content-h`, set by the page
// view), so whatever follows starts on the next page.

export function CoverPage({ entry, kit }: { entry: Entry; kit: EntryEditKit }) {
  const variant = str(entry.variant)
  const centered = variant === "" || variant === "centered" || variant === "academic"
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
