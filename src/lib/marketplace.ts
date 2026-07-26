import type { TemplateDefinition, InitialBlock } from "@/types/template"
import type { StyleDefaults } from "@/types/block"
import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"

export interface MarketplaceListParams {
  category?: string
  sort?: "upvotes" | "newest" | "name" | "usage"
  search?: string
  cursor?: string
  limit?: number
}

export interface MarketplaceListResult {
  templates: TemplateDefinition[]
  nextCursor: string | null
}

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

export async function listMarketplaceTemplates(
  params: MarketplaceListParams = {}
): Promise<MarketplaceListResult> {
  const url = new URL(getApiUrl("/api/templates/marketplace"))
  if (params.category) url.searchParams.set("category", params.category)
  if (params.sort) url.searchParams.set("sort", params.sort)
  if (params.search) url.searchParams.set("search", params.search)
  if (params.cursor) url.searchParams.set("cursor", params.cursor)
  if (params.limit) url.searchParams.set("limit", String(params.limit))

  const urlStr = url.toString()
  console.log("[marketplace] fetching templates", { url: urlStr, params })

  const res = await fetch(urlStr, {
    headers: apiHeaders(),
    credentials: "same-origin",
  })

  console.log("[marketplace] response", { status: res.status, ok: res.ok })

  if (!res.ok) {
    let body: Record<string, unknown> | undefined
    try { body = await res.json() as Record<string, unknown> } catch {}
    console.error("[marketplace] request failed", { status: res.status, body, statusText: res.statusText })
    throw new Error(body?.error ? String(body.error) : `Failed to load marketplace templates (${res.status})`)
  }
  const data = (await res.json()) as {
    templates: Record<string, unknown>[]
    nextCursor: string | null
  }
  console.log("[marketplace] received templates", { count: data.templates.length, nextCursor: data.nextCursor })
  return {
    templates: data.templates.map(normalizeMarketplaceTemplate),
    nextCursor: data.nextCursor,
  }
}

export async function getMarketplaceTemplate(
  id: string
): Promise<{ template: TemplateDefinition; hasUpvoted: boolean }> {
  const res = await fetch(getApiUrl(`/api/templates/marketplace/${id}`), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) {
    if (res.status === 404) throw new Error("Template not found")
    throw new Error("Failed to load template")
  }
  const data = (await res.json()) as {
    template: Record<string, unknown>
    hasUpvoted: boolean
  }
  return {
    template: normalizeMarketplaceTemplate(data.template),
    hasUpvoted: data.hasUpvoted,
  }
}

export async function publishMarketplaceTemplate(
  template: TemplateDefinition
): Promise<void> {
  const res = await fetch(getApiUrl("/api/templates/marketplace"), {
    method: "POST",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({
      id: template.id,
      name: template.name,
      description: template.description,
      category: template.category,
      icon: template.icon,
      initialBlocks: template.initialBlocks,
      pdfDefaults: template.pdfDefaults,
      styleDefaults: template.styleDefaults,
      preamble: template.preamble,
      tags: template.tags,
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    if (res.status === 403) {
      throw new Error((body as any).error || "Publishing requires a Premium plan")
    }
    throw new Error((body as any).error || "Failed to publish template")
  }
}

export async function deleteMarketplaceTemplate(id: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/templates/marketplace/${id}`), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok && res.status !== 404) {
    throw new Error("Failed to delete marketplace template")
  }
}

export async function toggleUpvote(
  id: string
): Promise<{ upvoted: boolean; upvotes: number }> {
  const res = await fetch(getApiUrl(`/api/templates/marketplace/${id}/upvote`), {
    method: "POST",
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) {
    throw new Error("Failed to toggle upvote")
  }
  return (await res.json()) as { upvoted: boolean; upvotes: number }
}

function normalizeMarketplaceTemplate(raw: Record<string, unknown>): TemplateDefinition {
  const pdfDefaults = parseJsonField<Record<string, unknown> | null>(raw.pdf_defaults, null)
  const styleDefaults = parseJsonField<Record<string, unknown> | null>(raw.style_defaults, null)
  return {
    id: raw.id as string,
    name: raw.name as string,
    description: (raw.description as string) ?? "",
    category: (raw.category as string) as TemplateDefinition["category"],
    icon: (raw.icon as string) ?? undefined,
    initialBlocks: parseJsonField<InitialBlock[]>(raw.initial_blocks, []),
    pdfDefaults: pdfDefaults ?? undefined,
    styleDefaults: styleDefaults as StyleDefaults | undefined,
    preamble: (raw.preamble as string) ?? undefined,
    tags: parseJsonField<string[]>(raw.tags, []),
    featured: (raw.featured as number) === 1,
    upvotes: (raw.upvotes as number) ?? 0,
    usageCount: (raw.usage_count as number) ?? 0,
    author: {
      id: raw.author_id as string,
      name: (raw.author_name as string) ?? "Anonymous",
      avatar: (raw.author_avatar as string) ?? null,
    },
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
  }
}

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T
    } catch {
      return fallback
    }
  }
  return value as T
}
