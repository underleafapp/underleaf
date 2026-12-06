import { describe, expect, it } from "vitest"
import { LOCAL_TEMPLATES, documentFromTemplate } from "./templates"

describe("local templates", () => {
  for (const template of LOCAL_TEMPLATES) {
    it(`${template.id} makes a valid document`, async () => {
      const document = await documentFromTemplate(template, "")
      expect(document.content.length).toBeGreaterThan(2)
      expect(new Set(document.content.map((node) => node.id)).size).toBe(document.content.length)
      expect(document.title).toBeTruthy()
    })
  }
  it("a given title replaces the template's own", async () => {
    const document = await documentFromTemplate(LOCAL_TEMPLATES.find((t) => t.id === "paper")!, "My paper")
    expect(document.title).toBe("My paper")
    expect(document.publishing.frontMatter?.title).toBe("My paper")
  })
})
