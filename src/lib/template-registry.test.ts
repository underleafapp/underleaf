import { describe, it, expect, beforeEach } from "vitest"

const { markTourCompleted, resetTourCompleted } = await import("./onboarding")
const { getStartingTemplate, getTemplate, getBuiltInTemplates, createDefaultBlocks } = await import("./template-registry")

beforeEach(() => {
  localStorage.clear()
})

describe("getStartingTemplate", () => {
  it("returns the welcome template for a first-time user creating a blank document", () => {
    const def = getStartingTemplate()
    expect(def.id).toBe("welcome")
  })

  it("returns blank once the tour has been completed", () => {
    markTourCompleted()
    const def = getStartingTemplate()
    expect(def.id).toBe("blank")
  })

  it("respects an explicitly requested template for first-time users", () => {
    const def = getStartingTemplate("academic-report")
    expect(def.id).toBe("academic-report")
  })

  it("respects an explicitly requested template object for first-time users", () => {
    const def = getStartingTemplate(getTemplate("technical-doc"))
    expect(def.id).toBe("technical-doc")
  })

  it("respects an explicitly requested blank template object", () => {
    const def = getStartingTemplate(getTemplate("blank"))
    expect(def.id).toBe("blank")
  })

  it("returns blank after the tour is completed and reset restores welcome", () => {
    markTourCompleted()
    expect(getStartingTemplate().id).toBe("blank")
    resetTourCompleted()
    expect(getStartingTemplate().id).toBe("welcome")
  })
})

describe("welcome template", () => {
  it("is a built-in template", () => {
    expect(getBuiltInTemplates().some((t) => t.id === "welcome")).toBe(true)
  })

  it("resolves to a valid template definition", () => {
    const def = getTemplate("welcome")
    expect(def.name).toBe("Getting Started")
    expect(def.initialBlocks.length).toBeGreaterThan(0)
  })

  it("builds valid blocks", () => {
    const blocks = createDefaultBlocks(getTemplate("welcome"))
    expect(blocks.length).toBe(getTemplate("welcome").initialBlocks.length)
    expect(blocks.every((b) => b.id.length > 0 && b.type.length > 0)).toBe(true)
  })
})
