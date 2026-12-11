/**
 * Page templates as publishing settings. Applying one is a plain
 * `setPublishing`, so every field is spelled out (publishing merges
 * shallowly) and switching templates never leaves the previous one's layout
 * behind. `article` spells out `headingNumbering: null`: the explicit key
 * removes a numbering that `conference` or `thesis` set (`setPublishing` never
 * stores the null).
 *
 * - article: one column, 11pt, normal margins, unnumbered headings (the defaults).
 * - conference: two columns, 10pt, compact margins, justified; front matter
 *   floats across both columns.
 * - thesis: one column, 12pt, wide margins, numbered headings, each h1
 *   starting a new page.
 */
export const PUBLISHING_TEMPLATES = [
  {
    id: "article", label: "Article", description: "One column, 11pt, normal margins.",
    publishing: { columns: 1, fontSize: 11, margin: "normal", lineSpacing: 0.65, justify: false, chapterBreaks: false, headingNumbering: null },
  },
  {
    id: "conference", label: "Conference paper", description: "Two columns, 10pt, compact margins, numbered sections; front matter spans both columns.",
    publishing: { columns: 2, fontSize: 10, margin: "compact", lineSpacing: 0.55, justify: true, chapterBreaks: false, headingNumbering: "1.1" },
  },
  {
    id: "thesis", label: "Thesis", description: "One column, 12pt, wide margins, numbered headings, chapters start on a new page.",
    publishing: { columns: 1, fontSize: 12, margin: "wide", lineSpacing: 0.8, justify: true, chapterBreaks: true, headingNumbering: "1.1" },
  },
] as const

export type PublishingTemplateId = (typeof PUBLISHING_TEMPLATES)[number]["id"]

/** Page margin in millimetres for each `publishing.margin` preset. The print stylesheet and format-spec checks both read this. */
export const PAGE_MARGIN_MM = { compact: 15, normal: 25, wide: 35 } as const
