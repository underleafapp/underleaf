import { describe, expect, it } from "vitest"

import {
  CANONICAL_NODE_DEFINITIONS,
  CANONICAL_ELEMENT_TYPES,
  findNodeDefinition,
  findNodeDefinitionParityIssues,
} from "./node-definition-registry"

describe("canonical node definition registry", () => {
  it("has a complete schema/plugin/exporter/agent registration for every persisted type", () => {
    expect(CANONICAL_NODE_DEFINITIONS.map((definition) => definition.type)).toEqual(CANONICAL_ELEMENT_TYPES)
    expect(findNodeDefinitionParityIssues()).toEqual([])
    for (const type of CANONICAL_ELEMENT_TYPES) {
      const definition = findNodeDefinition(type)
      expect(definition?.schema).toBeDefined()
      expect(definition?.plugin.interactive).toBeTruthy()
      expect(definition?.plugin.static).toBeTruthy()
      expect(definition?.exporter.print).toBe(true)
      expect(definition?.agent.read).toBe(true)
      expect(definition?.agent.replace).toBe(true)
    }
  })

  it("reports missing and duplicate definitions instead of silently accepting drift", () => {
    const definitions = CANONICAL_NODE_DEFINITIONS.slice(1)
    const issues = findNodeDefinitionParityIssues(definitions)
    expect(issues.some((issue) => issue.code === "missing-definition" && issue.type === CANONICAL_ELEMENT_TYPES[0])).toBe(true)
    expect(findNodeDefinitionParityIssues([
      ...CANONICAL_NODE_DEFINITIONS,
      CANONICAL_NODE_DEFINITIONS[0],
    ]).some((issue) => issue.code === "duplicate-canonical-type")).toBe(true)
  })
})

