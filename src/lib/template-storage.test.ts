import { describe, it, expect, afterEach, beforeEach } from "vitest"
import "fake-indexeddb/auto"
import { saveCustomTemplate, loadCustomTemplates, deleteCustomTemplate } from "./template-storage"

async function clearTemplates() {
  const templates = await loadCustomTemplates()
  for (const t of templates) {
    await deleteCustomTemplate(t.id)
  }
}

describe("template-storage", () => {
  beforeEach(clearTemplates)

  afterEach(() => {
    indexedDB.deleteDatabase("underleaf-templates")
  })

  const sampleTemplate = {
    id: "custom-1",
    name: "My Template",
    description: "A custom template",
    icon: "📄",
    category: "custom" as const,
    initialBlocks: [{ type: "section" as const, overrides: { heading: "Section", content: "" } }],
  }

  it("saves and loads custom templates", async () => {
    await saveCustomTemplate(sampleTemplate)
    const loaded = await loadCustomTemplates()
    expect(loaded.length).toBe(1)
    expect(loaded[0].id).toBe("custom-1")
    expect(loaded[0].name).toBe("My Template")
    expect(loaded[0].category).toBe("custom")
    expect(loaded[0].initialBlocks).toEqual(sampleTemplate.initialBlocks)
  })

  it("saves multiple templates", async () => {
    await saveCustomTemplate(sampleTemplate)
    await saveCustomTemplate({ ...sampleTemplate, id: "custom-2", name: "Template 2" })
    const loaded = await loadCustomTemplates()
    expect(loaded.length).toBe(2)
  })

  it("returns empty array when no templates exist", async () => {
    const loaded = await loadCustomTemplates()
    expect(loaded).toEqual([])
  })

  it("overwrites template with same id", async () => {
    await saveCustomTemplate(sampleTemplate)
    await saveCustomTemplate({ ...sampleTemplate, name: "Updated" })
    const loaded = await loadCustomTemplates()
    expect(loaded.length).toBe(1)
    expect(loaded[0].name).toBe("Updated")
  })

  it("deletes a custom template", async () => {
    await saveCustomTemplate(sampleTemplate)
    await deleteCustomTemplate("custom-1")
    const loaded = await loadCustomTemplates()
    expect(loaded.length).toBe(0)
  })

  it("handles deleting non-existent template", async () => {
    await expect(deleteCustomTemplate("nonexistent")).resolves.not.toThrow()
  })
})
