import { describe, expect, it } from "vitest"
import { BlockTypeEnum } from "@/lib/validation"
import { PLANNING_SYSTEM_PROMPT, SYSTEM_PROMPT } from "./prompts"
import { TEMPLATES } from "./types"

/** Slice out one section of a prompt between two literal markers. */
function sectionBetween(
  prompt: string,
  start: string,
  end: string
): string {
  const from = prompt.indexOf(start)
  const to = prompt.indexOf(end, from + start.length)
  expect(from).toBeGreaterThanOrEqual(0)
  expect(to).toBeGreaterThan(from)
  return prompt.slice(from + start.length, to)
}

/** Every documented block/template id lives on its own `- <id>:` line. */
function documentedIds(section: string): string[] {
  return [...section.matchAll(/^- ([\w-]+):/gm)].map((m) => m[1])
}

describe("SYSTEM_PROMPT", () => {
  const blockTypesSection = sectionBetween(
    SYSTEM_PROMPT,
    "Block types:\n",
    "\n\nAVAILABLE TEMPLATES"
  )
  const templatesSection = sectionBetween(
    SYSTEM_PROMPT,
    "AVAILABLE TEMPLATES (use selectTemplate first for new docs):\n",
    "\n\n"
  )

  it("documents every validation block type", () => {
    const documented = new Set(documentedIds(blockTypesSection))
    for (const type of BlockTypeEnum.options) {
      expect(documented.has(type), `block type "${type}" must be documented`).toBe(true)
    }
  })

  it("lists every selectable template", () => {
    const documented = new Set(documentedIds(templatesSection))
    const ids = Object.keys(TEMPLATES)
    expect(documented.size).toBe(ids.length)
    for (const id of ids) {
      expect(documented.has(id), `template "${id}" must be listed`).toBe(true)
    }
  })

  it("locks behaviour-critical directives against regression", () => {
    expect(SYSTEM_PROMPT).toContain("NO askUser()")
    expect(SYSTEM_PROMPT).toContain("setTitle AFTER building blocks")
    expect(SYSTEM_PROMPT).toContain("complete(")
  })
})

describe("PLANNING_SYSTEM_PROMPT", () => {
  it("locks behaviour-critical directives against regression", () => {
    expect(PLANNING_SYSTEM_PROMPT).toContain("NO askUser()")
    expect(PLANNING_SYSTEM_PROMPT).toContain("Tools: selectTemplate")
    expect(PLANNING_SYSTEM_PROMPT).toContain("complete(")
  })
})