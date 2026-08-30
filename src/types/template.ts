import type { Value } from "platejs"

export interface TemplateNodeSeed {
  /** Native Plate node family used by the template factory. */
  type: string
  name?: string
  overrides?: Record<string, unknown>
}

export interface TemplateAuthor {
  id: string
  name: string
  avatar?: string | null
}

export interface TemplateDefinition {
  id: string
  name: string
  description: string
  category: "blank" | "academic" | "report" | "technical" | "custom"
  icon?: string
  content: Value
  pdfDefaults?: Record<string, unknown>
  styleDefaults?: Record<string, unknown>
  preamble?: string
  // Marketplace fields
  author?: TemplateAuthor
  upvotes?: number
  hasUpvoted?: boolean
  featured?: boolean
  tags?: string[]
  usageCount?: number
  createdAt?: string
  updatedAt?: string
}
