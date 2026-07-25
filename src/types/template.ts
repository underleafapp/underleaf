import type { BlockType } from "./block"
import type { StyleDefaults } from "./block"

export interface InitialBlock {
  type: BlockType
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
  initialBlocks: InitialBlock[]
  pdfDefaults?: Record<string, unknown>
  styleDefaults?: StyleDefaults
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
