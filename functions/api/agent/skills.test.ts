import { describe, expect, it } from "vitest"
import { getAgentSkill, MAX_AGENT_SKILL_INSTRUCTIONS_CHARS } from "../../../src/contracts/agent/skills"
import { readCuratedSkillInstructions } from "./curated-skill-instructions"
import { executeTool } from "./tools"
import type { Session } from "./types"

const session = (): Session => ({
  id: "session-skill",
  messages: [],
  content: [{ id: "p-1", type: "p", children: [{ text: "Draft" }] }],
  title: "Report",
  publishing: { pageNumbers: true },
  variables: [],
  status: "active",
  updatedAt: 1,
})

describe("curated server agent skills", () => {
  it("loads trusted instructions only for known catalog IDs and keeps them bounded", () => {
    for (const skillId of ["academic-report", "improve-document", "check-pdf-layout"] as const) {
      const instructions = readCuratedSkillInstructions(skillId)
      expect(instructions).toBeTruthy()
      expect(instructions!.length).toBeLessThanOrEqual(MAX_AGENT_SKILL_INSTRUCTIONS_CHARS)
      expect(instructions).toContain(`version ${getAgentSkill(skillId)?.version}`)
    }
    expect(readCuratedSkillInstructions("bad-id" as never)).toBeUndefined()
    expect(readCuratedSkillInstructions("toString" as never)).toBeUndefined()
  })

  it("lists metadata without loading or returning full instructions", () => {
    const result = executeTool("listSkills", {}, session(), "[]")

    expect(result.success).toBe(true)
    expect(result.state).toBeUndefined()
    expect(result.operation).toMatchObject({
      type: "listSkills",
      skills: expect.arrayContaining([
        expect.objectContaining({ id: "academic-report", version: "1.0.0", requiredTools: expect.arrayContaining(["readDocument", "compileDocument"]) }),
        expect.objectContaining({ id: "improve-document" }),
        expect.objectContaining({ id: "check-pdf-layout", verification: expect.stringContaining("visual review requires") }),
      ]),
    })
    expect(JSON.stringify(result.operation)).not.toContain("Never fabricate sources")
  })

  it("loads one skill by stable ID and rejects unknown IDs at execution", () => {
    const loaded = executeTool("readSkill", { skillId: "check-pdf-layout" }, session(), "[]")
    expect(loaded.success).toBe(true)
    expect(loaded.operation).toMatchObject({
      type: "readSkill",
      skillId: "check-pdf-layout",
      version: "1.0.0",
      instructions: expect.stringContaining("does not show rendered pages"),
    })
    const output = loaded.operation?.instructions
    expect(typeof output).toBe("string")
    expect((output as string).length).toBeLessThanOrEqual(MAX_AGENT_SKILL_INSTRUCTIONS_CHARS)

    const unknown = executeTool("readSkill", { skillId: "untrusted-skill" }, session(), "[]")
    expect(unknown).toMatchObject({ success: false, error: "Unknown skill: untrusted-skill" })
    expect(executeTool("readSkill", { skillId: "academic-report", extra: true }, session(), "[]")).toMatchObject({
      success: false,
      error: "readSkill: accepts only skillId",
    })
    expect(executeTool("listSkills", { instructions: true }, session(), "[]")).toMatchObject({
      success: false,
      error: "listSkills: does not accept arguments",
    })
  })
})
