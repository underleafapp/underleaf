import { describe, it, expect } from "vitest"

describe("template-registry", () => {
  it("getTemplate returns built-in template", async () => {
    const { getTemplate } = await import("@/lib/template-registry")
    const t = getTemplate("blank")
    expect(t).toBeDefined()
    expect(t.id).toBe("blank")
    expect(t.name).toBe("Blank Document")
  })

  it("getTemplate returns blank for unknown id", async () => {
    const { getTemplate } = await import("@/lib/template-registry")
    const t = getTemplate("nonexistent")
    expect(t).toBeDefined()
    expect(t.id).toBe("blank")
  })

  it("getBuiltInTemplates returns all templates", async () => {
    const { getBuiltInTemplates } = await import("@/lib/template-registry")
    const templates = getBuiltInTemplates()
    expect(templates.length).toBeGreaterThanOrEqual(5)
    const ids = templates.map(t => t.id)
    expect(ids).toContain("blank")
    expect(ids).toContain("academic-report")
    expect(ids).toContain("lab-report")
  })

  it("getAllTemplates deduplicates custom templates", async () => {
    const { getAllTemplates } = await import("@/lib/template-registry")
    const custom = [{ id: "blank", name: "Custom Blank", description: "", category: "blank" as const, icon: "", initialBlocks: [], pdfDefaults: {}, styleDefaults: {} }]
    const all = getAllTemplates(custom)
    const blankCount = all.filter(t => t.id === "blank").length
    expect(blankCount).toBe(1)
  })

  it("getAllTemplates includes custom templates with new ids", async () => {
    const { getAllTemplates } = await import("@/lib/template-registry")
    const custom = [{ id: "custom-1", name: "My Template", description: "", category: "custom" as const, icon: "", initialBlocks: [], pdfDefaults: {}, styleDefaults: {} }]
    const all = getAllTemplates(custom)
    expect(all.find(t => t.id === "custom-1")).toBeDefined()
  })

  it("createDefaultBlocks creates blocks from template", async () => {
    const { createDefaultBlocks } = await import("@/lib/template-registry")
    const blocks = createDefaultBlocks("blank")
    expect(Array.isArray(blocks)).toBe(true)
  })

  it("createDefaultBlocks creates blocks from template definition", async () => {
    const { createDefaultBlocks, getTemplate } = await import("@/lib/template-registry")
    const def = getTemplate("academic-report")
    const blocks = createDefaultBlocks(def)
    expect(blocks.length).toBeGreaterThan(0)
    expect(blocks[0].type).toBe("cover")
  })
})
