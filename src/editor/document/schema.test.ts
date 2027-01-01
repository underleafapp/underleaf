import { describe, expect, it } from "vitest"
import {
  UNDERLEAF_DOCUMENT_SCHEMA,
  CURRENT_DOCUMENT_VERSION,
  createEmptyContent,
} from "@underleaf/document-core/schema"

function stripKeys(document: object, keys: string[]) {
  return Object.fromEntries(
    Object.entries(document).filter(([k]) => !keys.includes(k)),
  )
}

const validDocument = {
  version: 2,
  schemaRevision: 2,
  id: "doc-1",
  title: "My document",
  content: [
    { id: "n-1", type: "h1", children: [{ text: "Intro" }] },
    { id: "n-2", type: "p", children: [{ text: "Body", bold: true }] },
  ],
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z",
}

describe("UNDERLEAF_DOCUMENT_SCHEMA", () => {
  it("accepts a minimal V2 plate document", () => {
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(validDocument)
    expect(parsed.version).toBe(CURRENT_DOCUMENT_VERSION)
    expect(parsed.content[0].id).toBe("n-1")
  })

  it("defaults variables and publishing when absent", () => {
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(
      stripKeys(validDocument, ["variables", "publishing"]),
    )
    expect(parsed.variables).toEqual([])
    expect(parsed.publishing).toEqual({})
  })

  it("rejects V1 payloads (hard format break)", () => {
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(
      { ...validDocument, version: 1 },
    ).success).toBe(false)
  })

  it("rejects documents without a version", () => {
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(
      stripKeys(validDocument, ["version"]),
    ).success).toBe(false)
  })

  it("rejects content nodes without an id or type (identity contract)", () => {
    const noId = { ...validDocument, content: [{ type: "p", children: [{ text: "x" }] }] }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(noId).success).toBe(false)

    const noType = { ...validDocument, content: [{ id: "n-1", children: [{ text: "x" }] }] }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(noType).success).toBe(false)
  })

  it("rejects retired and alias element types", () => {
    const nested = {
      ...validDocument,
      content: [{ id: "n-1", type: "problem", children: [{ type: "p", children: [{ text: "x" }] }] }],
    }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(nested).success).toBe(false)
  })

  it.each([
    { type: "theorem", kind: "lemma" },
    ...["problem", "resume", "invoice", "memo", "stats"].map((kind) => ({ type: "entry", kind })),
  ])("rejects the retired $kind block at the top level and when nested", (retired) => {
    const node = { id: "retired", ...retired, children: [{ text: "" }] }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...validDocument, content: [node] }).success).toBe(false)
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      ...validDocument,
      content: [{ id: "wrapped", type: "callout", children: [node] }],
    }).success).toBe(false)
  })

  it("rejects malformed descendants and duplicate nested identities", () => {
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      ...validDocument,
      content: [{ id: "n-1", type: "p", children: [{ type: "link" }] }],
    }).success).toBe(false)

    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      ...validDocument,
      content: [{ id: "n-1", type: "p", children: [{ id: "n-1", type: "span", children: [{ text: "x" }] }] }],
    }).success).toBe(false)
  })

  it("requires texExpression on equation nodes", () => {
    const missingExpression = {
      ...validDocument,
      content: [{ id: "n-1", type: "equation", children: [{ text: "" }] }],
    }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(missingExpression).success).toBe(false)

    const validEquation = {
      ...validDocument,
      content: [{ id: "n-1", type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] }],
    }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(validEquation).success).toBe(true)
  })

  it("createEmptyContent returns a single id-carrying paragraph", () => {
    const empty = createEmptyContent()
    expect(empty).toHaveLength(1)
    const [node] = empty
    const withId = node as { type?: string; id?: string }
    expect(withId.type).toBe("p")
    expect(typeof withId.id).toBe("string")
    expect(withId.id!.length).toBeGreaterThan(0)
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      ...validDocument,
      content: empty,
    }).success).toBe(true)
  })

  it("rejects deeply nested content before recursive parsing can overflow", () => {
    let node: any = { id: "leaf", type: "p", children: [{ text: "x" }] }
    for (let index = 0; index < 101; index++) {
      node = { id: `wrapper-${index}`, type: "blockquote", children: [node] }
    }
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...validDocument, content: [node] })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.some((issue) => issue.message.includes("nesting depth"))).toBe(true)
  })

  it("rejects oversized node trees before descending through every branch", () => {
    const root = {
      id: "root",
      type: "p",
      children: Array.from({ length: 100_001 }, (_, index) => ({ text: String(index) })),
    }
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...validDocument, content: [root] })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.some((issue) => issue.message.includes("maximum of 100000"))).toBe(true)
  })
})
