import { z } from "zod"

/**
 * Record blocks ("entries"): content that is a set of named fields rather
 * than flowing prose, such as a resume position, a degree, a project, a
 * contact header or a homework problem. One element type, `entry`, carries a
 * `kind` that picks the fields, the editor card and the PDF layout, so a new
 * kind is data here plus a renderer, not new wiring through every layer.
 *
 * Text fields are plain text. Problem fields also accept inline `$…$` math.
 */
export const ENTRY_KINDS = ["experience", "education", "project", "contact", "problem"] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

export type EntryFieldInput = "text" | "multiline" | "list" | "links" | "toggle"

export interface EntryFieldDefinition {
  readonly key: string
  readonly label: string
  readonly input: EntryFieldInput
  readonly placeholder?: string
  /** Half-width fields sit two to a row in the edit card. */
  readonly half?: boolean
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
}

const DATES: readonly EntryFieldDefinition[] = [
  { key: "startDate", label: "Start", input: "text", placeholder: "Jan 2024", half: true },
  { key: "endDate", label: "End", input: "text", placeholder: "Present", half: true },
]

export const ENTRY_KIND_DEFINITIONS: Readonly<Record<EntryKind, EntryKindDefinition>> = Object.freeze({
  experience: {
    kind: "experience",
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
  const title = entryText(node, definition.titleField) || (definition.kind === "problem" ? entryText(node, "question").slice(0, 60) : "")
  return title ? `${definition.name}: ${title}` : definition.name
}

const SHORT = z.string().max(500)
const LONG = z.string().max(20000)
const LIST = z.array(z.string().max(2000)).max(100)

export const ENTRY_LINK_SCHEMA = z.object({ label: z.string().max(200), url: z.string().max(2000) }).strict()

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
} as const

export const ENTRY_NODE_DATA_SCHEMA = z.object({
  kind: ENTRY_FIELD_SCHEMAS.kind,
  ...Object.fromEntries(Object.entries(ENTRY_FIELD_SCHEMAS).filter(([key]) => key !== "kind").map(([key, schema]) => [key, schema.optional()])),
}).passthrough()

/** A new, empty entry of one kind. Fields are added as they are filled in, so the stored node stays small. */
export function createEntryNode(kind: EntryKind): Record<string, unknown> {
  return { type: "entry", kind, children: [{ text: "" }] }
}
