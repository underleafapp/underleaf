import { CONTENT_SCHEMA, VARIABLE_SCHEMA } from "@underleaf/document-core/schema"
import { templateRevision } from "@underleaf/document-core/templates"
import { serializedSize, truncate, MAX_MARKETPLACE_CONTENT, MAX_MARKETPLACE_PREAMBLE, MAX_MARKETPLACE_TAGS, MAX_MARKETPLACE_TAG_LENGTH, MAX_MARKETPLACE_NAME, MAX_MARKETPLACE_DESCRIPTION } from "../utils/limits"
import { z } from "zod"

const variablesSchema = z.array(VARIABLE_SCHEMA).max(1000)
const metadataSchema = z.record(z.string(), z.unknown())

export interface MarketplacePayload {
  id: string
  name: string
  description: string
  category: string
  icon: string | null
  content: unknown
  pdfDefaults: Record<string, unknown>
  variables: Array<{ key: string; value: string }>
  styleDefaults: Record<string, unknown>
  preamble: string
  tags: string[]
}

export interface MarketplaceTemplateRow {
  id: string
  name: string
  description: string
  content: string
  pdf_defaults: string | null
  variables: string
  style_defaults: string | null
  preamble: string | null
  category?: string
  icon?: string | null
  tags?: string
  featured?: number
  usage_count?: number
  upvotes?: number
  author_id?: string
  author_name?: string
  author_avatar?: string | null
  created_at?: number
  updated_at?: number
}

export type MarketplacePayloadResult =
  | { ok: true; payload: MarketplacePayload; contentJson: string; pdfDefaultsJson: string | null; variablesJson: string; styleDefaultsJson: string | null }
  | { ok: false; message: string }

export function normalizeMarketplacePayload(body: Record<string, unknown>): MarketplacePayloadResult {
  if (typeof body.id !== "string" || !body.id.trim() || body.id.length > 128
    || typeof body.name !== "string" || !body.name.trim()) {
    return { ok: false, message: "Missing required fields: id, name" }
  }
  const content = CONTENT_SCHEMA.safeParse(body.content)
  if (!content.success) return { ok: false, message: "A valid Plate content value is required" }
  const contentJson = JSON.stringify(content.data)
  if (contentJson.length > MAX_MARKETPLACE_CONTENT) {
    return { ok: false, message: `Template content exceeds ${(MAX_MARKETPLACE_CONTENT / 1024 / 1024).toFixed(1)} MB limit` }
  }
  const variables = variablesSchema.safeParse(body.variables ?? [])
  if (!variables.success) return { ok: false, message: "Template variables must be a valid native variable list" }

  const pdfDefaults = metadataSchema.safeParse(body.pdfDefaults ?? {})
  const styleDefaults = metadataSchema.safeParse(body.styleDefaults ?? {})
  const pdfDefaultsJson = pdfDefaults.success && serializedSize(pdfDefaults.data) <= 64 * 1024 ? JSON.stringify(pdfDefaults.data) : null
  const styleDefaultsJson = styleDefaults.success && serializedSize(styleDefaults.data) <= 64 * 1024 ? JSON.stringify(styleDefaults.data) : null
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((tag): tag is string => typeof tag === "string")
      .map((tag) => tag.trim().slice(0, MAX_MARKETPLACE_TAG_LENGTH)).filter(Boolean).slice(0, MAX_MARKETPLACE_TAGS)
    : []
  return {
    ok: true,
    payload: {
      id: body.id.trim(),
      name: truncate(body.name, MAX_MARKETPLACE_NAME),
      description: truncate(body.description, MAX_MARKETPLACE_DESCRIPTION),
      category: truncate(body.category, 50),
      icon: truncate(body.icon, 200) || null,
      content: content.data,
      pdfDefaults: pdfDefaultsJson ? JSON.parse(pdfDefaultsJson) as Record<string, unknown> : {},
      variables: variables.data,
      styleDefaults: styleDefaultsJson ? JSON.parse(styleDefaultsJson) as Record<string, unknown> : {},
      preamble: body.preamble ? truncate(body.preamble, MAX_MARKETPLACE_PREAMBLE) : "",
      tags,
    },
    contentJson,
    pdfDefaultsJson,
    variablesJson: JSON.stringify(variables.data),
    styleDefaultsJson,
  }
}

function parseJsonColumn<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback
  try { return JSON.parse(value) as T } catch { throw new Error("Stored marketplace template has invalid JSON") }
}

export async function marketplaceRevision(row: MarketplaceTemplateRow): Promise<string> {
  return templateRevision({
    name: row.name,
    description: row.description ?? "",
    content: parseJsonColumn(row.content, []),
    pdfDefaults: parseJsonColumn(row.pdf_defaults, {}),
    variables: parseJsonColumn(row.variables, []),
    styleDefaults: parseJsonColumn(row.style_defaults, {}),
    preamble: row.preamble ?? "",
  })
}

export function marketplaceRow(payload: MarketplacePayload, user: {
  id: string
  name: string | null
  avatarUrl: string | null
}, now: number): MarketplaceTemplateRow {
  return {
    id: payload.id,
    name: payload.name,
    description: payload.description,
    category: payload.category,
    icon: payload.icon,
    content: JSON.stringify(payload.content),
    pdf_defaults: Object.keys(payload.pdfDefaults).length ? JSON.stringify(payload.pdfDefaults) : null,
    variables: JSON.stringify(payload.variables),
    style_defaults: Object.keys(payload.styleDefaults).length ? JSON.stringify(payload.styleDefaults) : null,
    preamble: payload.preamble || null,
    tags: JSON.stringify(payload.tags),
    featured: 0,
    usage_count: 0,
    upvotes: 0,
    author_id: user.id,
    author_name: user.name ?? "Anonymous",
    author_avatar: user.avatarUrl,
    created_at: now,
    updated_at: now,
  }
}

export async function normalizedMarketplaceRevision(payload: MarketplacePayload): Promise<string> {
  return templateRevision(payload)
}
