import { describe, expect, it } from "vitest"

import { findNodeSchemaIssues } from "@underleaf/document-core/schema"

describe("node-specific persistence schemas", () => {
  it("preserves the stable equation error and path", () => {
    expect(findNodeSchemaIssues([
      { id: "eq", type: "equation", children: [{ text: "" }] },
    ])).toEqual([
      { path: [0, "texExpression"], message: "Equation nodes require a string texExpression" },
    ])
  })

  it("validates custom payloads while still walking nested nodes", () => {
    const issues = findNodeSchemaIssues([{
      id: "diagram",
      type: "mermaid",
      source: 123,
      children: [{ id: "eq", type: "inline_equation", children: [{ text: "" }] }],
    }])
    expect(issues.map((issue) => issue.path)).toEqual([
      [0, "source"],
      [0, "children", 0, "texExpression"],
    ])
  })
})

