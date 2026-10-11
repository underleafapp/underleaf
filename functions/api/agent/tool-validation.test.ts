import { describe, expect, it } from "vitest"
import { TOOL_DEFINITIONS } from "./tool-definitions"
import { validateSingleToolArgs, validateToolBatch } from "./tool-validation"

const node = { id: "n-1", type: "p", children: [{ text: "Hello" }] }

const VALID_ARGS: Record<string, Record<string, unknown>> = {
  readDocument: {},
  insertNodes: { nodes: [node] },
  replaceNode: { nodeId: "n-1", node },
  removeNodes: { nodeIds: ["n-1"] },
  moveNodes: { nodeIds: ["n-1"] },
  setTitle: { title: "Title" },
  setPublishing: { publishing: {} },
  setVariables: { variables: [] },
  selectTemplate: { templateId: "blank" },
  listSkills: {},
  readSkill: { skillId: "academic-report" },
  compileDocument: {},
  showChanges: {},
  askUser: { question: "Which style?" },
  complete: { changesMade: [], validation: "Checked", message: "Done" },
}

describe("agent tool validation", () => {
  it("keeps every declared tool paired with a validator", () => {
    expect(TOOL_DEFINITIONS.map((definition) => definition.name).sort()).toEqual(Object.keys(VALID_ARGS).sort())
    for (const [name, args] of Object.entries(VALID_ARGS)) {
      expect(validateSingleToolArgs(name, args), name).toEqual({ valid: true })
    }
  })

  it("does not treat Object prototype properties as registered tools", () => {
    expect(validateSingleToolArgs("toString", {})).toEqual({ valid: false, error: "Unknown tool: toString" })
    expect(validateSingleToolArgs("constructor", {})).toEqual({ valid: false, error: "Unknown tool: constructor" })
  })

  it("rejects mixed, duplicate, and empty node identity lists", () => {
    for (const nodeIds of [["a", 1], ["a", "a"], [""]]) {
      expect(validateSingleToolArgs("removeNodes", { nodeIds }).valid).toBe(false)
      expect(validateSingleToolArgs("moveNodes", { nodeIds }).valid).toBe(false)
    }
  })

  it("rejects ambiguous and empty insertion anchors", () => {
    expect(validateSingleToolArgs("insertNodes", { nodes: [node], beforeId: "a", afterId: "b" }).valid).toBe(false)
    expect(validateSingleToolArgs("insertNodes", { nodes: [node], beforeId: "" }).valid).toBe(false)
    expect(validateSingleToolArgs("moveNodes", { nodeIds: ["a"], afterId: "" }).valid).toBe(false)
  })

  it("normalizes provider field aliases into one call shape", () => {
    const result = validateToolBatch([
      { id: "call-1", name: "readDocument", parameters: { limit: 2 } },
      { toolCallId: "call-2", toolName: "showChanges", input: {} },
    ])
    expect(result).toEqual({
      valid: true,
      calls: [
        { toolCallId: "call-1", name: "readDocument", args: { limit: 2 } },
        { toolCallId: "call-2", name: "showChanges", args: {} },
      ],
    })
  })

  it("requires a single control call at the end of a batch", () => {
    expect(validateToolBatch([
      { name: "complete", args: VALID_ARGS.complete },
      { name: "readDocument", args: {} },
    ])).toMatchObject({ valid: false, error: expect.stringContaining("must be the last") })
    expect(validateToolBatch([
      { name: "askUser", args: VALID_ARGS.askUser },
      { name: "complete", args: VALID_ARGS.complete },
    ])).toMatchObject({ valid: false, error: expect.stringContaining("Multiple control") })
  })

  it("rejects oversized questions and document read ranges", () => {
    expect(validateSingleToolArgs("askUser", { question: "x".repeat(10_001) }).valid).toBe(false)
    expect(validateSingleToolArgs("readDocument", { limit: 21 }).valid).toBe(false)
    expect(validateSingleToolArgs("readDocument", { offset: 501 }).valid).toBe(false)
  })

  it("strictly rejects unknown skill IDs and arguments outside the bounded skill tools", () => {
    expect(validateSingleToolArgs("readSkill", { skillId: "not-a-skill" })).toEqual({
      valid: false,
      error: "Unknown skill: not-a-skill",
    })
    expect(validateSingleToolArgs("readSkill", { skillId: "x".repeat(65) }).valid).toBe(false)
    expect(validateSingleToolArgs("listSkills", { instructions: true })).toEqual({
      valid: false,
      error: "listSkills: does not accept arguments",
    })
    expect(validateSingleToolArgs("readSkill", { skillId: "academic-report", extra: true })).toEqual({
      valid: false,
      error: "readSkill: accepts only skillId",
    })
    expect(validateToolBatch([{ id: "skill", name: "readSkill", args: { skillId: "unknown" } }]).valid).toBe(false)
  })
})
