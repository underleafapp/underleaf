import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import "fake-indexeddb/auto"
import {
  saveCustomTemplate,
  loadCustomTemplates,
  deleteCustomTemplate,
  setUseRemoteStorage,
  migrateLocalTemplates,
} from "./template-storage"
import type { TemplateDefinition } from "@/types/template"

function makeTemplate(id: string, overrides: Partial<TemplateDefinition> = {}): TemplateDefinition {
  return {
    id,
    name: `Template ${id}`,
    description: `Description for ${id}`,
    icon: "📄",
    category: "custom",
    initialBlocks: [{ type: "section", overrides: { heading: "Section", content: "" } }],
    ...overrides,
  }
}

async function clearAll() {
  const templates = await loadCustomTemplates()
  for (const t of templates) {
    await deleteCustomTemplate(t.id)
  }
}

describe("template-storage (IndexedDB)", () => {
  beforeEach(() => {
    setUseRemoteStorage(false)
  })

  beforeEach(clearAll)

  afterEach(() => {
    indexedDB.deleteDatabase("underleaf-templates")
  })

  it("saves and loads custom templates", async () => {
    const t = makeTemplate("custom-1")
    await saveCustomTemplate(t)
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].id).toBe("custom-1")
    expect(loaded[0].name).toBe("Template custom-1")
    expect(loaded[0].initialBlocks).toEqual(t.initialBlocks)
  })

  it("saves multiple templates", async () => {
    await saveCustomTemplate(makeTemplate("a"))
    await saveCustomTemplate(makeTemplate("b"))
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(2)
  })

  it("returns empty array when no templates exist", async () => {
    const loaded = await loadCustomTemplates()
    expect(loaded).toEqual([])
  })

  it("overwrites template with same id", async () => {
    await saveCustomTemplate(makeTemplate("overwrite", { name: "Original" }))
    await saveCustomTemplate(makeTemplate("overwrite", { name: "Updated" }))
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].name).toBe("Updated")
  })

  it("deletes a custom template", async () => {
    await saveCustomTemplate(makeTemplate("del-me"))
    await deleteCustomTemplate("del-me")
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(0)
  })

  it("handles deleting non-existent template", async () => {
    await expect(deleteCustomTemplate("nonexistent")).resolves.not.toThrow()
  })

  it("preserves all template fields after round-trip", async () => {
    const full: TemplateDefinition = {
      id: "full-test",
      name: "Full Template",
      description: "Full description",
      icon: "🚀",
      category: "academic",
      initialBlocks: [
        { type: "cover", overrides: { title: "Title", author: "Author" } },
        { type: "section", overrides: { heading: "Intro" } },
        { type: "code", overrides: { language: "rust", code: "fn main() {}" } },
      ],
      pdfDefaults: { pageNumbers: true, fontSize: 12 },
      preamble: "#set text(font: \"Serif\")",
      styleDefaults: {
        headingFont: "Serif",
        bodyFont: "Serif",
        primaryColor: "#1a1a2e",
        backgroundColor: "#ffffff",
        fontHeading: "Serif",
        fontBody: "Serif",
      },
      tags: ["academic", "report"],
    }
    await saveCustomTemplate(full)
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(1)
    // idbSave always forces category to "custom" for local storage
    expect(loaded[0]).toMatchObject({
      id: "full-test",
      name: "Full Template",
      description: "Full description",
      icon: "🚀",
      category: "custom",
      preamble: "#set text(font: \"Serif\")",
    })
    expect(loaded[0].initialBlocks).toHaveLength(3)
    expect(loaded[0].pdfDefaults).toMatchObject({ pageNumbers: true, fontSize: 12 })
    expect(loaded[0].tags).toEqual(["academic", "report"])
  })

  it("handles template without optional fields", async () => {
    const minimal: TemplateDefinition = {
      id: "minimal",
      name: "Minimal",
      description: "Minimal template",
      category: "custom",
      initialBlocks: [],
    }
    await saveCustomTemplate(minimal)
    const loaded = await loadCustomTemplates()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].initialBlocks).toEqual([])
  })

  it("returns distinct copies (not same reference)", async () => {
    const t = makeTemplate("ref-test")
    await saveCustomTemplate(t)
    const loaded = await loadCustomTemplates()
    loaded[0].name = "Mutated"
    const reloaded = await loadCustomTemplates()
    expect(reloaded[0].name).toBe("Template ref-test")
  })

  it("persists across multiple open/close cycles", async () => {
    await saveCustomTemplate(makeTemplate("persist"))
    const first = await loadCustomTemplates()
    expect(first).toHaveLength(1)
    const second = await loadCustomTemplates()
    expect(second).toHaveLength(1)
  })

  it("store is empty after deleting last template", async () => {
    await saveCustomTemplate(makeTemplate("last"))
    await deleteCustomTemplate("last")
    expect(await loadCustomTemplates()).toEqual([])
  })

  describe("migrateLocalTemplates", () => {
    beforeEach(() => {
      setUseRemoteStorage(false)
    })

    it("migrates nothing when no local templates", async () => {
      await migrateLocalTemplates()
    })

    it("skips migration after already migrated", async () => {
      await saveCustomTemplate(makeTemplate("migrate-me"))
      await migrateLocalTemplates()
      // Second call should skip
      await migrateLocalTemplates()
    })
  })

  describe("remote storage", () => {
    beforeEach(() => {
      setUseRemoteStorage(true)
    })

    it("throws on remote save if fetch fails", async () => {
      const t = makeTemplate("remote-fail")
      await expect(saveCustomTemplate(t)).rejects.toThrow()
    })
  })
})
