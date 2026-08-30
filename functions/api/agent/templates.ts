import { getBuiltInTemplates } from "@/lib/template-registry"
import type { DocumentContent, PublishingSettings } from "./types"

interface AgentTemplate {
  id: string
  name: string
  content: DocumentContent
  publishing: PublishingSettings
}

let templateNodeCounter = 0

function id(prefix: string): string {
  templateNodeCounter += 1
  return `${prefix}-${templateNodeCounter}-${crypto.randomUUID()}`
}

function cloneWithFreshIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneWithFreshIds)
  if (!value || typeof value !== "object") return value

  const source = value as Record<string, unknown>
  const clone: Record<string, unknown> = { ...source }
  if (typeof clone.id === "string") clone.id = id("node")
  if (Array.isArray(clone.children)) clone.children = clone.children.map(cloneWithFreshIds)
  return clone
}

export function createAgentTemplate(templateId: string): AgentTemplate | null {
  const definition = getBuiltInTemplates().find((template) => template.id === templateId)
  if (!definition) return null

  // The browser and agent use the same built-in template catalog. Clone the
  // native Plate value before assigning fresh IDs so applying a template can
  // never collide with IDs from another invocation or an existing document.
  return {
    id: definition.id,
    name: definition.name,
    content: cloneWithFreshIds(definition.content) as DocumentContent,
    publishing: { ...(definition.pdfDefaults ?? {}) } as PublishingSettings,
  }
}
