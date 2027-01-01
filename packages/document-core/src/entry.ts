import { z } from "zod"
import modelConstants from "./model-constants.json"

/**
 * Record blocks ("entries") store named fields for timelines, signatures and
 * cover pages. The `kind` determines which fields and layout the editor uses.
 */
export type EntryKind = "timeline" | "signature" | "cover"
export const ENTRY_KINDS = modelConstants.entryKinds as unknown as readonly [EntryKind, ...EntryKind[]]

export type EntryFieldInput = "text" | "multiline" | "toggle" | "pairs"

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
  /** For `pairs`: the two keys each row stores, e.g. a milestone's date and event. */
  readonly pair?: readonly [EntryPairPart, EntryPairPart]
}

export interface EntryKindDefinition {
  readonly kind: EntryKind
  readonly name: string
  /** One-line description for the slash menu and agent guide. */
  readonly description: string
  readonly variants: readonly string[]
  readonly fields: readonly EntryFieldDefinition[]
  readonly example: Readonly<Record<string, unknown>>
}

export const ENTRY_KIND_DEFINITIONS: Readonly<Record<EntryKind, EntryKindDefinition>> = Object.freeze({
  timeline: {
    kind: "timeline",
    name: "Timeline",
    description: "Dated milestones in order: a date and what happened, on an accent line.",
    variants: ["vertical", "compact"],
    fields: [
      { key: "title", label: "Caption", input: "text", placeholder: "Optional, shown above the timeline" },
      { key: "milestones", label: "Milestones", input: "pairs", pair: [{ key: "date", label: "Date", placeholder: "Q1 2026" }, { key: "event", label: "Milestone", placeholder: "Beta launch" }] },
    ],
    example: { kind: "timeline", milestones: [{ date: "Q1 2026", event: "Research and design" }, { date: "Q2 2026", event: "Beta launch" }, { date: "Q4 2026", event: "General availability" }] },
  },
  signature: {
    kind: "signature",
    name: "Signatures",
    description: "Lines to sign on, each with the signer's name and title underneath and, optionally, a signature image on the line, side by side.",
    variants: ["side-by-side", "stacked"],
    fields: [
      { key: "title", label: "Caption", input: "text", placeholder: "Optional, e.g. Agreed and accepted" },
      { key: "signers", label: "Signers", input: "pairs", pair: [{ key: "name", label: "Name", placeholder: "Jane Doe" }, { key: "role", label: "Title", placeholder: "CEO, Acme Corp" }] },
      { key: "dateLine", label: "Date line under each signature", input: "toggle" },
    ],
    example: { kind: "signature", signers: [{ name: "Jane Doe", role: "CEO, Acme Corp" }, { name: "John Smith", role: "Director, Globex" }], dateLine: true },
  },
  cover: {
    kind: "cover",
    name: "Cover page",
    description: "A cover page of its own: title, subject, author, organization, registration number and date, with an optional logo. A block like any other, so it prints wherever it is placed.",
    variants: ["centered", "minimal", "academic"],
    fields: [
      { key: "title", label: "Title", input: "text", placeholder: "Untitled" },
      { key: "subject", label: "Subject", input: "text", placeholder: "Subject or subtitle" },
      { key: "author", label: "Author", input: "text", placeholder: "Author", half: true },
      { key: "college", label: "Organization", input: "text", placeholder: "University or organization", half: true },
      { key: "registrationNumber", label: "Registration number", input: "text", placeholder: "Registration or ID number", half: true },
      { key: "date", label: "Date", input: "text", placeholder: "Date", half: true },
    ],
    example: { kind: "cover", title: "Self-Attention", subject: "A visual study guide", author: "Jane Doe", college: "State University", date: "7 December 2026" },
  },
})

export function isEntryKind(value: unknown): value is EntryKind {
  return typeof value === "string" && (ENTRY_KINDS as readonly string[]).includes(value)
}

export function entryKindOf(node: Readonly<Record<string, unknown>>): EntryKind {
  return isEntryKind(node.kind) ? node.kind : "timeline"
}

export function entryVariantOf(node: Readonly<Record<string, unknown>>): string {
  const definition = ENTRY_KIND_DEFINITIONS[entryKindOf(node)]
  return typeof node.variant === "string" && definition.variants.includes(node.variant) ? node.variant : definition.variants[0]!
}

export function entryText(node: Readonly<Record<string, unknown>>, key: string): string {
  const value = node[key]
  return typeof value === "string" ? value.trim() : ""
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

/** Short label for outlines and change lists: "Timeline: Launch plan". */
export function entryTitle(node: Readonly<Record<string, unknown>>): string {
  const definition = ENTRY_KIND_DEFINITIONS[entryKindOf(node)]
  const firstPair = definition.fields.find((field) => field.input === "pairs")
  const title = entryText(node, "title")
    || (firstPair?.pair ? Object.values(entryPairs(node, firstPair.key)[0] ?? {}).find(Boolean) ?? "" : "")
  return title ? `${definition.name}: ${title}` : definition.name
}

/**
 * A signer's signature image is stored in the block as a data URL, because the
 * PDF is printed with every network request blocked. Anything else is dropped.
 */
export const SIGNATURE_IMAGE_MAX_LENGTH = 4_000_000
const SIGNATURE_IMAGE_RE = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/

export function safeSignatureImage(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= SIGNATURE_IMAGE_MAX_LENGTH && SIGNATURE_IMAGE_RE.test(value) ? value : undefined
}

export interface EntrySigner { name: string; role: string; image?: string }

/** The signers of a signature block, trimmed; a signer with no name, title or image is dropped. */
export function entrySigners(node: Readonly<Record<string, unknown>>): EntrySigner[] {
  const value = node.signers
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    const name = typeof record.name === "string" ? record.name.trim() : ""
    const role = typeof record.role === "string" ? record.role.trim() : ""
    const image = safeSignatureImage(record.image)
    return name || role || image ? [{ name, role, ...(image ? { image } : {}) }] : []
  })
}

const SHORT = z.string().max(500)

/** Every field any kind uses; a field a kind does not list is ignored by its renderer. */
export const ENTRY_FIELD_SCHEMAS = {
  kind: z.enum(ENTRY_KINDS),
  variant: z.string().max(40),
  title: SHORT,
  milestones: z.array(z.object({ date: SHORT.optional(), event: z.string().max(2000).optional() }).strict()).max(60),
  author: SHORT, college: SHORT, registrationNumber: SHORT,
  logo: z.string().max(SIGNATURE_IMAGE_MAX_LENGTH).regex(SIGNATURE_IMAGE_RE, "A cover logo must be a PNG, JPEG, WebP, GIF or SVG data URL"),
  date: SHORT, subject: SHORT,
  signers: z.array(z.object({ name: SHORT.optional(), role: SHORT.optional(), image: z.string().max(SIGNATURE_IMAGE_MAX_LENGTH).regex(SIGNATURE_IMAGE_RE, "A signature image must be a PNG, JPEG, WebP, GIF or SVG data URL").optional() }).strict()).max(8),
  dateLine: z.boolean(),
} as const

export const ENTRY_NODE_DATA_SCHEMA = z.object({
  kind: ENTRY_FIELD_SCHEMAS.kind,
  ...Object.fromEntries(Object.entries(ENTRY_FIELD_SCHEMAS).filter(([key]) => key !== "kind").map(([key, schema]) => [key, schema.optional()])),
}).passthrough()

/** A new, empty entry of one kind. Fields are added as they are filled in, so the stored node stays small. */
export function createEntryNode(kind: EntryKind): Record<string, unknown> {
  return { type: "entry", kind, children: [{ text: "" }] }
}
