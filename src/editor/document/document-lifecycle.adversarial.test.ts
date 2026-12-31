import { describe, it, expect } from "vitest"
import {
  UNDERLEAF_DOCUMENT_SCHEMA,
  CURRENT_DOCUMENT_VERSION,
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  createEmptyContent,
  type UnderleafDocument,
} from "@underleaf/document-core/schema"

const makeValidDoc = (overrides: Partial<UnderleafDocument> = {}): UnderleafDocument => ({
  version: CURRENT_DOCUMENT_VERSION,
  schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
  id: "doc-adv-1",
  title: "Adversarial Document Test",
  content: [
    { id: "node-1", type: "h1", children: [{ text: "Heading 1" }] },
    { id: "node-2", type: "p", children: [{ text: "Paragraph body text" }] },
  ],
  variables: [{ key: "company", value: "Acme Corp" }],
  publishing: {
    paperSize: "a4",
    margin: "normal",
    fontSize: 11,
  },
  createdAt: "2026-08-30T00:00:00.000Z",
  updatedAt: "2026-08-30T00:00:00.000Z",
  ...overrides,
})

describe("Document Lifecycle & Schema Boundary Adversarial Tests", () => {
  describe("Schema validation on malformed & hostile document structures", () => {
    it("accepts valid canonical V2 Underleaf documents", () => {
      const doc = makeValidDoc()
      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(doc)
      expect(parsed.version).toBe(2)
      expect(parsed.id).toBe("doc-adv-1")
      expect(parsed.content).toHaveLength(2)
    })

    it("rejects documents with duplicate IDs across sibling or nested nodes", () => {
      // Sibling duplicate ID
      const siblingDup = makeValidDoc({
        content: [
          { id: "node-dup", type: "h1", children: [{ text: "First" }] },
          { id: "node-dup", type: "p", children: [{ text: "Second" }] },
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(siblingDup).success).toBe(false)

      // Nested duplicate ID
      const nestedDup = makeValidDoc({
        content: [
          {
            id: "node-parent",
            type: "blockquote",
            children: [
              { id: "node-parent", type: "p", children: [{ text: "Nested dup" }] },
            ],
          },
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(nestedDup).success).toBe(false)
    })

    it("rejects nodes without an id or with an empty id string", () => {
      const missingId = makeValidDoc({
        content: [
          { type: "p", children: [{ text: "No ID" }] } as any,
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(missingId).success).toBe(false)

      const emptyId = makeValidDoc({
        content: [
          { id: "", type: "p", children: [{ text: "Empty ID" }] },
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(emptyId).success).toBe(false)
    })

    it("rejects nodes without a type or with an empty type string", () => {
      const missingType = makeValidDoc({
        content: [
          { id: "n1", children: [{ text: "No type" }] } as any,
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(missingType).success).toBe(false)

      const emptyType = makeValidDoc({
        content: [
          { id: "n1", type: "", children: [{ text: "Empty type" }] },
        ],
      })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(emptyType).success).toBe(false)
    })

    it("rejects non-array content structures (string, number, object, null)", () => {
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(makeValidDoc({ content: "string content" as any })).success).toBe(false)
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(makeValidDoc({ content: 12345 as any })).success).toBe(false)
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(makeValidDoc({ content: { id: "n1" } as any })).success).toBe(false)
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(makeValidDoc({ content: null as any })).success).toBe(false)
    })

    it("rejects titles exceeding the maximum 500 character limit", () => {
      const longTitle = "a".repeat(501)
      const invalid = makeValidDoc({ title: longTitle })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(invalid).success).toBe(false)

      const maxTitle = "a".repeat(500)
      const valid = makeValidDoc({ title: maxTitle })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(valid).success).toBe(true)
    })

    it("rejects invalid publishing numbers (negative or zero fontSize / lineSpacing)", () => {
      const negativeFontSize = makeValidDoc({ publishing: { fontSize: -10 } })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(negativeFontSize).success).toBe(false)

      const zeroFontSize = makeValidDoc({ publishing: { fontSize: 0 } })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(zeroFontSize).success).toBe(false)

      const negativeLineSpacing = makeValidDoc({ publishing: { lineSpacing: -1.5 } })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(negativeLineSpacing).success).toBe(false)
    })

    it("rejects invalid margin enum values while preserving open passthrough properties", () => {
      const invalidMargin = makeValidDoc({ publishing: { margin: "gigantic" as any } })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(invalidMargin).success).toBe(false)

      // Forward-compatibility: unknown custom publishing properties pass through cleanly
      const customPublishing = makeValidDoc({ publishing: { futureOption: true, customTheme: "nord" } as any })
      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(customPublishing)
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect((parsed.data.publishing as any).customTheme).toBe("nord")
      }
    })

    it("handles prototype pollution payloads safely without contaminating object prototype", () => {
      const maliciousJson = JSON.stringify({
        version: 2,
        schemaRevision: 2,
        id: "doc-pollute",
        title: "Pollution Attempt",
        content: [{ id: "n1", type: "p", children: [{ text: "Safe" }] }],
        createdAt: "2026-08-30T00:00:00Z",
        updatedAt: "2026-08-30T00:00:00Z",
        __proto__: { isAdmin: true },
      })

      const raw = JSON.parse(maliciousJson)
      const result = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...raw, variables: [], publishing: {} })
      expect(result.success).toBe(true)
      expect(({} as any).isAdmin).toBeUndefined()
    })
  })

  describe("createEmptyContent initialization invariants", () => {
    it("generates a non-empty array with valid uuid-based identity and paragraph type", () => {
      const emptyContent = createEmptyContent()
      expect(Array.isArray(emptyContent)).toBe(true)
      expect(emptyContent).toHaveLength(1)
      const node = emptyContent[0] as { id?: string; type?: string; children?: unknown[] }
      expect(node.type).toBe("p")
      expect(typeof node.id).toBe("string")
      expect(node.id!.length).toBeGreaterThan(0)
      expect(node.children).toEqual([{ text: "" }])
    })
  })
})
