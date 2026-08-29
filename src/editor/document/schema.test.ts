import { describe, expect, it } from "vitest"
import {
  UNDERLEAF_DOCUMENT_SCHEMA,
  CURRENT_DOCUMENT_VERSION,
  createEmptyContent,
} from "./schema"

function stripKeys(document: object, keys: string[]) {
  return Object.fromEntries(
    Object.entries(document).filter(([k]) => !keys.includes(k)),
  )
}

const validDocument = {
  version: 2,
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

  it("does not deep-validate nested children (Plate normalization owns invariants)", () => {
    const nested = {
      ...validDocument,
      content: [{ id: "n-1", type: "problem", children: [{ type: "p", children: [{ text: "x" }] }] }],
    }
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(nested).success).toBe(true)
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
})
