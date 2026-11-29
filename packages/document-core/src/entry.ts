import { z } from "zod"

/**
 * Record blocks ("entries"): content that is a set of named fields rather
 * than flowing prose, such as a resume position, a degree, a project, a
 * contact header or a homework problem, and the components that give a printed
 * report or letter its shape: key figures, a timeline, a memo header and
 * signature lines. One element type, `entry`, carries a
 * `kind` that picks the fields, the editor card and the PDF layout, so a new
 * kind is data here plus a renderer, not new wiring through every layer.
 *
 * Text fields are plain text. Problem fields also accept inline `$…$` math.
 */
export const ENTRY_KINDS = ["experience", "education", "project", "contact", "problem", "stats", "timeline", "memo", "signature", "resume", "invoice"] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

export type EntryFieldInput = "text" | "multiline" | "list" | "links" | "toggle" | "pairs"

/** One half of a `pairs` row: the stored key and how the edit card labels it. */
export interface EntryPairPart {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
}

export interface EntryFieldDefinition {
  readonly key: string
  readonly label: string
  readonly input: EntryFieldInput
  readonly placeholder?: string
  /** Half-width fields sit two to a row in the edit card. */
  readonly half?: boolean
  /** For `pairs`: the two keys each row stores, e.g. a figure's value and label. */
  readonly pair?: readonly [EntryPairPart, EntryPairPart]
}

export interface EntryKindDefinition {
  readonly kind: EntryKind
  readonly name: string
  /** One-line description for the slash menu and agent guide. */
  readonly description: string
  readonly variants: readonly string[]
  readonly fields: readonly EntryFieldDefinition[]
  /** The field shown as the entry's title in outlines. */
  readonly titleField: string
  readonly example: Readonly<Record<string, unknown>>
  /** Edited in place on the page (click the text and type) rather than in a form card. */
  readonly inPlace?: boolean
  /** Fills a whole page: inserted on a page of its own, with a page break before it when the document has content. */
  readonly page?: boolean
  /** Kept so older documents render, but not offered in menus or the agent guide. */
  readonly retired?: boolean
  /** What a new block starts with; empty fields show their placeholder. */
  readonly starter?: Readonly<Record<string, unknown>>
}

const DATES: readonly EntryFieldDefinition[] = [
  { key: "startDate", label: "Start", input: "text", placeholder: "Jan 2024", half: true },
  { key: "endDate", label: "End", input: "text", placeholder: "Present", half: true },
]

export const ENTRY_KIND_DEFINITIONS: Readonly<Record<EntryKind, EntryKindDefinition>> = Object.freeze({
  experience: {
    kind: "experience",
    retired: true,
    name: "Experience",
    description: "A job or role: title, organization, dates, bullet points.",
    variants: ["standard", "compact"],
    titleField: "role",
    fields: [
      { key: "role", label: "Role", input: "text", placeholder: "Software Engineer", half: true },
      { key: "organization", label: "Organization", input: "text", placeholder: "Acme Corp", half: true },
      { key: "location", label: "Location", input: "text", placeholder: "Remote", half: true },
      { key: "current", label: "Current role", input: "toggle", half: true },
      ...DATES,
      { key: "summary", label: "Summary", input: "multiline", placeholder: "One or two sentences about the role" },
      { key: "bullets", label: "Highlights", input: "list", placeholder: "Shipped …" },
      { key: "technologies", label: "Technologies", input: "list", placeholder: "TypeScript" },
    ],
    example: { kind: "experience", role: "Software Engineer", organization: "Acme Corp", location: "Remote", startDate: "Jan 2024", endDate: "Present", current: true, bullets: ["Cut build time by 40%"], technologies: ["TypeScript", "Postgres"] },
  },
  education: {
    kind: "education",
    retired: true,
    name: "Education",
    description: "A degree or course of study: school, degree, dates, grades.",
    variants: ["standard", "compact"],
    titleField: "school",
    fields: [
      { key: "school", label: "School", input: "text", placeholder: "University of Somewhere", half: true },
      { key: "degree", label: "Degree", input: "text", placeholder: "B.Sc.", half: true },
      { key: "field", label: "Field", input: "text", placeholder: "Computer Science", half: true },
      { key: "location", label: "Location", input: "text", half: true },
      ...DATES,
      { key: "grade", label: "Grade", input: "text", placeholder: "GPA 3.9/4.0", half: true },
      { key: "honors", label: "Honors", input: "text", placeholder: "Dean's list", half: true },
      { key: "bullets", label: "Details", input: "list", placeholder: "Relevant coursework: …" },
    ],
    example: { kind: "education", school: "University of Somewhere", degree: "B.Sc.", field: "Computer Science", startDate: "2020", endDate: "2024", grade: "GPA 3.9/4.0" },
  },
  project: {
    kind: "project",
    retired: true,
    name: "Project",
    description: "A project: name, link, dates, what it does, technologies.",
    variants: ["standard", "compact"],
    titleField: "name",
    fields: [
      { key: "name", label: "Name", input: "text", placeholder: "Underleaf", half: true },
      { key: "role", label: "Role", input: "text", placeholder: "Creator", half: true },
      { key: "url", label: "Link", input: "text", placeholder: "https://…" },
      ...DATES,
      { key: "summary", label: "Summary", input: "multiline" },
      { key: "bullets", label: "Highlights", input: "list" },
      { key: "technologies", label: "Technologies", input: "list" },
    ],
    example: { kind: "project", name: "Underleaf", url: "https://underleaf.xyz", summary: "An agent-native document editor.", technologies: ["TypeScript", "React"] },
  },
  contact: {
    kind: "contact",
    retired: true,
    name: "Contact header",
    description: "A resume header: name, headline, email, phone, location, links.",
    variants: ["centered", "split"],
    titleField: "name",
    fields: [
      { key: "name", label: "Name", input: "text", placeholder: "Jane Doe", half: true },
      { key: "headline", label: "Headline", input: "text", placeholder: "Software Engineer", half: true },
      { key: "email", label: "Email", input: "text", placeholder: "jane@example.com", half: true },
      { key: "phone", label: "Phone", input: "text", half: true },
      { key: "location", label: "Location", input: "text", half: true },
      { key: "links", label: "Links", input: "links" },
    ],
    example: { kind: "contact", name: "Jane Doe", headline: "Software Engineer", email: "jane@example.com", location: "Berlin", links: [{ label: "GitHub", url: "https://github.com/jane" }] },
  },
  problem: {
    kind: "problem",
    name: "Problem",
    description: "A numbered problem with its solution; inline $math$ works in both.",
    variants: ["standard", "boxed"],
    titleField: "title",
    fields: [
      { key: "title", label: "Title", input: "text", placeholder: "Optional, shown after the number" },
      { key: "question", label: "Question", input: "multiline", placeholder: "Show that $x^2 \\ge 0$ for every real $x$." },
      { key: "solution", label: "Solution", input: "multiline", placeholder: "Leave empty to print the question only." },
    ],
    example: { kind: "problem", question: "Show that $x^2 \\ge 0$ for every real $x$.", solution: "Either $x \\ge 0$ or $x < 0$; in both cases the product of two numbers of the same sign is non-negative." },
  },
  stats: {
    kind: "stats",
    name: "Key figures",
    description: "A row of headline numbers, each with a short label, set large in the accent color.",
    variants: ["plain", "cards"],
    titleField: "title",
    fields: [
      { key: "title", label: "Caption", input: "text", placeholder: "Optional, shown above the figures" },
      { key: "figures", label: "Figures", input: "pairs", pair: [{ key: "value", label: "Value", placeholder: "42%" }, { key: "label", label: "Label", placeholder: "Revenue growth" }] },
    ],
    example: { kind: "stats", figures: [{ value: "42%", label: "Revenue growth" }, { value: "3.1M", label: "Active users" }, { value: "18", label: "Countries" }] },
  },
  timeline: {
    kind: "timeline",
    name: "Timeline",
    description: "Dated milestones in order: a date and what happened, on an accent line.",
    variants: ["vertical", "compact"],
    titleField: "title",
    fields: [
      { key: "title", label: "Caption", input: "text", placeholder: "Optional, shown above the timeline" },
      { key: "milestones", label: "Milestones", input: "pairs", pair: [{ key: "date", label: "Date", placeholder: "Q1 2026" }, { key: "event", label: "Milestone", placeholder: "Beta launch" }] },
    ],
    example: { kind: "timeline", milestones: [{ date: "Q1 2026", event: "Research and design" }, { date: "Q2 2026", event: "Beta launch" }, { date: "Q4 2026", event: "General availability" }] },
  },
  memo: {
    kind: "memo",
    name: "Memo header",
    description: "The To / From / Date / Subject block that opens a memo or business letter.",
    variants: ["standard", "boxed"],
    titleField: "subject",
    fields: [
      { key: "title", label: "Heading", input: "text", placeholder: "Memorandum" },
      { key: "to", label: "To", input: "text", placeholder: "All staff", half: true },
      { key: "from", label: "From", input: "text", placeholder: "Jane Doe, CEO", half: true },
      { key: "cc", label: "Cc", input: "text", half: true },
      { key: "date", label: "Date", input: "text", placeholder: "28 November 2026", half: true },
      { key: "subject", label: "Subject", input: "text", placeholder: "Office move" },
    ],
    example: { kind: "memo", title: "Memorandum", to: "All staff", from: "Jane Doe, CEO", date: "28 November 2026", subject: "Office move" },
  },
  signature: {
    kind: "signature",
    name: "Signatures",
    description: "Lines to sign on, each with the signer's name and title underneath, side by side.",
    variants: ["side-by-side", "stacked"],
    titleField: "title",
    fields: [
      { key: "title", label: "Caption", input: "text", placeholder: "Optional, e.g. Agreed and accepted" },
      { key: "signers", label: "Signers", input: "pairs", pair: [{ key: "name", label: "Name", placeholder: "Jane Doe" }, { key: "role", label: "Title", placeholder: "CEO, Acme Corp" }] },
      { key: "dateLine", label: "Date line under each signature", input: "toggle" },
    ],
    example: { kind: "signature", signers: [{ name: "Jane Doe", role: "CEO, Acme Corp" }, { name: "John Smith", role: "Director, Globex" }], dateLine: true },
  },
  resume: {
    kind: "resume",
    name: "Resume page",
    description: "A one-page resume in the classic single-column LaTeX layout: name, contact line, then ruled small-caps sections of entries (bold title and right-aligned date, italic subtitle and place, tight bullets) and skill lines.",
    variants: ["classic"],
    titleField: "name",
    fields: [],
    inPlace: true,
    page: true,
    starter: {
      kind: "resume",
      sections: [
        { title: "Education", entries: [{}] },
        { title: "Experience", entries: [{ bullets: [""] }] },
        { title: "Projects", entries: [{ bullets: [""] }] },
        { title: "Technical Skills", lines: [{ label: "Languages" }, { label: "Frameworks" }, { label: "Developer Tools" }] },
      ],
    },
    example: {
      kind: "resume", name: "Jane Doe",
      links: [{ label: "555-123-4567", url: "" }, { label: "jane@example.com", url: "mailto:jane@example.com" }, { label: "github.com/jane", url: "https://github.com/jane" }],
      sections: [
        { title: "Education", entries: [{ title: "State University", titleRight: "Springfield, IL", subtitle: "B.S. in Computer Science", subtitleRight: "Aug. 2020 – May 2024" }] },
        { title: "Experience", entries: [{ title: "Software Engineer", titleRight: "June 2024 – Present", subtitle: "Acme Corp", subtitleRight: "Remote", bullets: ["Cut build time by 40% by caching dependencies"] }] },
        { title: "Projects", entries: [{ title: "Gitstats", tags: "TypeScript, React", titleRight: "2023", bullets: ["Charts commit activity for any public repository"] }] },
        { title: "Technical Skills", lines: [{ label: "Languages", value: "TypeScript, Python, SQL" }] },
      ],
    },
  },
  invoice: {
    kind: "invoice",
    name: "Invoice page",
    description: "An invoice: number and dates, who it is from and billed to, line items (description, quantity, unit price) with the subtotal, tax and total worked out, and payment notes.",
    variants: ["standard"],
    titleField: "number",
    fields: [],
    inPlace: true,
    page: true,
    starter: { kind: "invoice", title: "Invoice", currency: "$", items: [{}] },
    example: {
      kind: "invoice", title: "Invoice", number: "INV-0042", issued: "1 Dec 2026", due: "31 Dec 2026", currency: "$", taxRate: "10",
      from: "Acme Studio\n12 Market Street\nSpringfield", billTo: "Globex Ltd\n4 Harbour Road\nShelbyville",
      items: [{ description: "Website design", quantity: "1", price: "2400" }, { description: "Hosting (months)", quantity: "12", price: "20" }],
      notes: "Pay by bank transfer within 30 days.",
    },
  },
})

export function isEntryKind(value: unknown): value is EntryKind {
  return typeof value === "string" && (ENTRY_KINDS as readonly string[]).includes(value)
}

export function entryKindOf(node: Readonly<Record<string, unknown>>): EntryKind {
  return isEntryKind(node.kind) ? node.kind : "experience"
}

export function entryVariantOf(node: Readonly<Record<string, unknown>>): string {
  const definition = ENTRY_KIND_DEFINITIONS[entryKindOf(node)]
  return typeof node.variant === "string" && definition.variants.includes(node.variant) ? node.variant : definition.variants[0]!
}

export function entryText(node: Readonly<Record<string, unknown>>, key: string): string {
  const value = node[key]
  return typeof value === "string" ? value.trim() : ""
}

export function entryList(node: Readonly<Record<string, unknown>>, key: string): string[] {
  const value = node[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim()) : []
}

export interface EntryLink { label: string; url: string }

export function entryLinks(node: Readonly<Record<string, unknown>>): EntryLink[] {
  const value = node.links
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const { label, url } = item as Record<string, unknown>
    const cleanUrl = typeof url === "string" ? url.trim() : ""
    const cleanLabel = typeof label === "string" ? label.trim() : ""
    return cleanUrl || cleanLabel ? [{ label: cleanLabel || cleanUrl, url: cleanUrl }] : []
  })
}

/** The rows of a `pairs` field, each as `{[key]: text}` with both halves trimmed; rows with both halves empty are dropped. */
export function entryPairs(node: Readonly<Record<string, unknown>>, field: string): Array<Record<string, string>> {
  const definition = ENTRY_KIND_DEFINITIONS[entryKindOf(node)].fields.find((item) => item.key === field)
  const value = node[field]
  if (!definition?.pair || !Array.isArray(value)) return []
  const [first, second] = definition.pair
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    const a = typeof record[first.key] === "string" ? (record[first.key] as string).trim() : ""
    const b = typeof record[second.key] === "string" ? (record[second.key] as string).trim() : ""
    return a || b ? [{ [first.key]: a, [second.key]: b }] : []
  })
}

/** "Jan 2024 – Present"; an entry marked current with no end date reads "– Present". */
export function entryDateRange(node: Readonly<Record<string, unknown>>): string {
  const start = entryText(node, "startDate")
  const end = entryText(node, "endDate") || (node.current === true ? "Present" : "")
  if (start && end) return `${start} – ${end}`
  return start || end
}

/** Short label for outlines and change lists: "Experience: Software Engineer". */
export function entryTitle(node: Readonly<Record<string, unknown>>): string {
  const definition = ENTRY_KIND_DEFINITIONS[entryKindOf(node)]
  const firstPair = definition.fields.find((field) => field.input === "pairs")
  const title = entryText(node, definition.titleField)
    || (definition.kind === "problem" ? entryText(node, "question").slice(0, 60) : "")
    || (firstPair?.pair ? Object.values(entryPairs(node, firstPair.key)[0] ?? {}).find(Boolean) ?? "" : "")
  return title ? `${definition.name}: ${title}` : definition.name
}

const SHORT = z.string().max(500)
const LONG = z.string().max(20000)
const LIST = z.array(z.string().max(2000)).max(100)

export const ENTRY_LINK_SCHEMA = z.object({ label: z.string().max(200), url: z.string().max(2000).optional() }).strict()

/** Every field any kind uses; a field a kind does not list is ignored by its renderer. */
export const ENTRY_FIELD_SCHEMAS = {
  kind: z.enum(ENTRY_KINDS),
  variant: z.string().max(40),
  role: SHORT, organization: SHORT, location: SHORT, current: z.boolean(),
  startDate: SHORT, endDate: SHORT, summary: LONG, bullets: LIST, technologies: LIST,
  school: SHORT, degree: SHORT, field: SHORT, grade: SHORT, honors: SHORT,
  name: SHORT, url: SHORT,
  headline: SHORT, email: SHORT, phone: SHORT, links: z.array(ENTRY_LINK_SCHEMA).max(20),
  title: SHORT, question: LONG, solution: LONG,
  figures: z.array(z.object({ value: SHORT.optional(), label: SHORT.optional() }).strict()).max(12),
  milestones: z.array(z.object({ date: SHORT.optional(), event: z.string().max(2000).optional() }).strict()).max(60),
  to: SHORT, from: z.string().max(2000), cc: SHORT, date: SHORT, subject: SHORT,
  signers: z.array(z.object({ name: SHORT.optional(), role: SHORT.optional() }).strict()).max(8),
  dateLine: z.boolean(),
  sections: z.array(z.object({
    title: SHORT.optional(),
    entries: z.array(z.object({ title: SHORT.optional(), tags: SHORT.optional(), titleRight: SHORT.optional(), subtitle: SHORT.optional(), subtitleRight: SHORT.optional(), bullets: LIST.optional() }).strict()).max(40).optional(),
    lines: z.array(z.object({ label: SHORT.optional(), value: z.string().max(2000).optional() }).strict()).max(40).optional(),
  }).strict()).max(20),
  number: SHORT, issued: SHORT, due: SHORT, billTo: LONG, notes: LONG, currency: z.string().max(8), taxRate: z.string().max(12),
  items: z.array(z.object({ description: z.string().max(2000).optional(), quantity: z.string().max(40).optional(), price: z.string().max(40).optional() }).strict()).max(200),
} as const

export const ENTRY_NODE_DATA_SCHEMA = z.object({
  kind: ENTRY_FIELD_SCHEMAS.kind,
  ...Object.fromEntries(Object.entries(ENTRY_FIELD_SCHEMAS).filter(([key]) => key !== "kind").map(([key, schema]) => [key, schema.optional()])),
}).passthrough()

/** A new, empty entry of one kind. Fields are added as they are filled in, so the stored node stays small. */
export function createEntryNode(kind: EntryKind): Record<string, unknown> {
  const starter = ENTRY_KIND_DEFINITIONS[kind].starter
  return { type: "entry", ...(starter ? structuredClone(starter) : {}), kind, children: [{ text: "" }] }
}

/** The kinds offered in menus and to agents; retired ones only keep older documents rendering. */
export const CURRENT_ENTRY_KINDS: readonly EntryKind[] = ENTRY_KINDS.filter((kind) => ENTRY_KIND_DEFINITIONS[kind].retired !== true)
