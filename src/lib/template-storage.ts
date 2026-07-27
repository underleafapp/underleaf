import type { TemplateDefinition } from "@/types/template"
import { getApiUrl } from "@/lib/api-url"
import { getUserId } from "@/lib/utils"

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": getUserId(),
  }
}

export async function saveCustomTemplate(template: TemplateDefinition): Promise<void> {
  const res = await fetch(getApiUrl("/api/templates"), {
    method: "POST",
    headers: apiHeaders(),
    credentials: "same-origin",
    body: JSON.stringify({
      ...template,
      updatedAt: Date.now(),
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as Record<string, unknown>).error as string || "Failed to save template")
  }
}

export async function loadCustomTemplates(): Promise<TemplateDefinition[]> {
  const res = await fetch(getApiUrl("/api/templates"), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as Record<string, unknown>).error as string || "Failed to load templates")
  }
  const data = (await res.json()) as { templates: TemplateDefinition[] }
  return data.templates ?? []
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/templates/${id}`), {
    method: "DELETE",
    headers: apiHeaders(),
    credentials: "same-origin",
  })
  if (!res.ok && res.status !== 404) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as Record<string, unknown>).error as string || "Failed to delete template")
  }
}
