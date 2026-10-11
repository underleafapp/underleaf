import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  AGENT_SKILL_CATALOG,
  AGENT_SKILL_IDS,
  formatAgentSkillCatalogForPrompt,
  getAgentSkill,
  isAgentSkillId,
} from "./skills"

const EXISTING_TOOLS = new Set([
  "readDocument", "insertNodes", "replaceNode", "removeNodes", "moveNodes", "setTitle",
  "setPublishing", "setVariables", "selectTemplate", "compileDocument", "showChanges",
  "askUser", "complete",
])

describe("runtime-neutral curated skill catalog", () => {
  it("has unique stable IDs, versions, triggers, existing tools, and honest verification notes", () => {
    expect(new Set(AGENT_SKILL_IDS).size).toBe(AGENT_SKILL_CATALOG.length)
    expect(AGENT_SKILL_IDS).toEqual(["academic-report", "improve-document", "check-pdf-layout"])
    expect(AGENT_SKILL_CATALOG.map((skill) => skill.id)).toEqual(AGENT_SKILL_IDS)
    for (const skill of AGENT_SKILL_CATALOG) {
      expect(skill.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(skill.description.trim()).not.toBe("")
      expect(skill.trigger.trim()).not.toBe("")
      expect(skill.requiredTools.length).toBeGreaterThan(0)
      expect(skill.requiredTools.every((tool) => EXISTING_TOOLS.has(tool))).toBe(true)
      expect(skill.verification.trim()).not.toBe("")
    }
    expect(getAgentSkill("missing-skill")).toBeUndefined()
    expect(isAgentSkillId("academic-report")).toBe(true)
    expect(isAgentSkillId("missing-skill")).toBe(false)
    expect(getAgentSkill("check-pdf-layout")?.verification).toContain("visual review requires actual rendered pages or screenshots")
  })

  it("keeps full guidance out of the shared contract and prompt catalog compact", () => {
    const source = readFileSync(resolve(import.meta.dirname, "skills.ts"), "utf8")
    const promptCatalog = formatAgentSkillCatalogForPrompt()
    expect(source).not.toContain("Never fabricate a citation")
    expect(source).not.toMatch(/(?:@\/|\.\.\/)+(?:components|routes|hooks|editor|lib|functions|electron)/)
    expect(source).not.toContain("window")
    expect(promptCatalog.length).toBeLessThan(2_000)
    expect(promptCatalog).toContain("academic-report@1.0.0")
    expect(promptCatalog).toContain("Required tools:")
    expect(promptCatalog).toContain("Verification:")
  })
})
