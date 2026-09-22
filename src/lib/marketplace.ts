import type { TemplateDefinition } from "@/types/template"
import { apiClient, ApiError, type ApiRequestOptions } from "@/lib/api-client"
import { useAuthStore } from "@/lib/auth-store"
import { getUserId } from "@/lib/utils"
import { CONTENT_SCHEMA } from "@/editor/document/schema"

export interface MarketplaceListParams {
  category?: string
  sort?: "top" | "upvotes" | "newest" | "name" | "usage"
  search?: string
  cursor?: string
  limit?: number
}

export interface MarketplaceListResult {
  templates: TemplateDefinition[]
  nextCursor: string | null
}

function apiHeaders(): Record<string, string> {
  let userId: string
  try {
    userId = useAuthStore.getState().effectiveUserId || getUserId()
  } catch {
    userId = getUserId()
  }
  return {
    "Content-Type": "application/json",
    "x-user-id": userId,
  }
}

function requestOptions(): ApiRequestOptions {
  return { headers: apiHeaders() }
}

export async function listMarketplaceTemplates(
  params: MarketplaceListParams = {}
): Promise<MarketplaceListResult> {
  let data: { templates: Record<string, unknown>[]; nextCursor: string | null }
  try {
    data = await apiClient.templates.marketplace.list(params, requestOptions())
  } catch (error) {
    if (error instanceof ApiError && error.status > 0 && !error.message.startsWith("Request failed")) throw error
    if (error instanceof ApiError && error.status > 0) {
      throw new Error(`Failed to load marketplace templates (${error.status})`, { cause: error })
    }
    throw error
  }
  return {
    templates: data.templates.map(normalizeMarketplaceTemplate),
    nextCursor: data.nextCursor,
  }
}

export async function getMarketplaceTemplate(
  id: string
): Promise<{ template: TemplateDefinition; hasUpvoted: boolean }> {
  let data: { template: Record<string, unknown>; hasUpvoted: boolean }
  try {
    data = await apiClient.templates.marketplace.get(id, requestOptions())
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw new Error("Template not found", { cause: error })
    if (error instanceof ApiError) throw new Error("Failed to load template", { cause: error })
    throw error
  }
  return {
    template: normalizeMarketplaceTemplate(data.template),
    hasUpvoted: data.hasUpvoted,
  }
}

export async function publishMarketplaceTemplate(
  template: TemplateDefinition
): Promise<void> {
  try {
    await apiClient.templates.marketplace.publish({
      id: template.id,
      name: template.name,
      description: template.description,
      category: template.category,
      icon: template.icon,
      content: template.content,
      pdfDefaults: template.pdfDefaults,
      styleDefaults: template.styleDefaults,
      preamble: template.preamble,
      tags: template.tags,
    }, requestOptions())
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 403) {
        throw new Error(error.message.startsWith("Request failed") ? "Publishing requires a Premium plan" : error.message, { cause: error })
      }
      throw new Error(error.message.startsWith("Request failed") ? "Failed to publish template" : error.message, { cause: error })
    }
    throw error
  }
}

export async function deleteMarketplaceTemplate(id: string): Promise<void> {
  try {
    await apiClient.templates.marketplace.remove(id, requestOptions())
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return
    if (error instanceof ApiError) throw new Error("Failed to delete marketplace template", { cause: error })
    throw error
  }
}

export async function toggleUpvote(
  id: string
): Promise<{ upvoted: boolean; upvotes: number }> {
  try {
    return await apiClient.templates.marketplace.upvote(id, requestOptions())
  } catch (error) {
    if (error instanceof ApiError) {
      throw new Error(error.message.startsWith("Request failed") ? "Failed to toggle upvote" : error.message, { cause: error })
    }
    throw error
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isTemplateCategory(value: unknown): value is TemplateDefinition["category"] {
  return value === "blank" || value === "academic" || value === "report" || value === "technical" || value === "custom"
}

function isPlateNode(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.text === "string") return true
  return typeof value.type === "string" && Array.isArray(value.children) && value.children.every(isPlateNode)
}

function isPlateValue(value: unknown): value is TemplateDefinition["content"] {
  return Array.isArray(value) && value.every(isPlateNode)
}

export function normalizeMarketplaceTemplate(raw: Record<string, unknown>): TemplateDefinition {
  const parsedContent = parseJsonField(raw.content, [])
  const parsedPdfDefaults = parseJsonField(raw.pdf_defaults, null)
  const parsedStyleDefaults = parseJsonField(raw.style_defaults, null)
  const parsedTags = parseJsonField(raw.tags, [])

  const contentValidation = CONTENT_SCHEMA.safeParse(parsedContent)
  const content: TemplateDefinition["content"] = contentValidation.success && isPlateValue(contentValidation.data)
    ? contentValidation.data
    : []
  const pdfDefaults = isRecord(parsedPdfDefaults) ? parsedPdfDefaults : undefined
  const styleDefaults = isRecord(parsedStyleDefaults) ? parsedStyleDefaults : undefined
  const tags = Array.isArray(parsedTags) && parsedTags.every((tag) => typeof tag === "string")
    ? parsedTags
    : []

  const category = isTemplateCategory(raw.category)
    ? raw.category
    : "custom"

  return {
    id: typeof raw.id === "string" ? raw.id : "",
    name: typeof raw.name === "string" ? raw.name : "Untitled template",
    description: typeof raw.description === "string" ? raw.description : "",
    category,
    icon: typeof raw.icon === "string" ? raw.icon : undefined,
    content,
    pdfDefaults,
    styleDefaults,
    preamble: typeof raw.preamble === "string" ? raw.preamble : undefined,
    tags,
    featured: raw.featured === 1,
    upvotes: typeof raw.upvotes === "number" ? raw.upvotes : 0,
    hasUpvoted: typeof raw.hasUpvoted === "boolean" ? raw.hasUpvoted : false,
    usageCount: typeof raw.usage_count === "number" ? raw.usage_count : 0,
    author: {
      id: typeof raw.author_id === "string" ? raw.author_id : "",
      name: typeof raw.author_name === "string" ? raw.author_name : "Anonymous",
      avatar: typeof raw.author_avatar === "string" ? raw.author_avatar : null,
    },
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
  }
}

export function parseJsonField(value: unknown, fallback: unknown): unknown {
  if (value === null || value === undefined) return fallback
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return fallback
    }
  }
  return value
}
