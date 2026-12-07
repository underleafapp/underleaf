// @vitest-environment node
import { readFileSync } from "node:fs"

import { buildCatalog } from "../../../scripts/build-template-catalog"
import { groupTemplates, type LocalTemplate } from "./local-home-client"

describe("template marketplace catalog", () => {
  it("matches its sources in templates/marketplace", () => {
    const published = readFileSync(new URL("../../../public/templates/catalog.json", import.meta.url), "utf8")
    expect(published).toBe(`${JSON.stringify(buildCatalog(), null, 2)}\n`)
  })

  it("inlines the VIT cover logo so the cover prints offline", () => {
    const vit = buildCatalog().templates.find((template) => template.id === "vit-assignment")
    expect((vit?.publishing?.coverPage as { logo?: string } | undefined)?.logo).toMatch(/^data:image\/png;base64,/)
  })

  it("groups templates by category, starters first", () => {
    const template = (id: string, category?: string): LocalTemplate => ({ id, name: id, description: "", ...(category ? { category } : {}), blocks: [] })
    const groups = groupTemplates([template("essay"), template("vit", "Assignments"), template("notes", "Starters")])
    expect(groups.map(([category, list]) => [category, list.map((t) => t.id)])).toEqual([["Starters", ["essay", "notes"]], ["Assignments", ["vit"]]])
  })
})
