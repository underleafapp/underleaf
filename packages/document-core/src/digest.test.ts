import { describe, expect, it } from "vitest"
import { canonicalJson, digestBytes, documentRevision } from "./digest"
import type { UnderleafDocument } from "./schema"

function document(overrides: Partial<UnderleafDocument> = {}): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: "doc-1",
    title: "Notes",
    content: [{ id: "paragraph-1", type: "p", children: [{ text: "Hello" }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("canonical document digests", () => {
  it("follows JSON omission and array-null semantics while sorting object keys", () => {
    expect(canonicalJson({ z: undefined, b: [undefined, , 3], a: 1 })).toBe('{"a":1,"b":[null,null,3]}')
    expect(() => canonicalJson(undefined)).toThrow("undefined top-level")
    const cycle: { child?: unknown } = {}
    cycle.child = cycle
    expect(() => canonicalJson(cycle)).toThrow("cyclic")
    expect(() => canonicalJson(1n)).toThrow("bigint")
  })

  it("derives revision only from editable native state", async () => {
    const initial = document()
    const first = await documentRevision(initial)
    const metadataOnly = await documentRevision(document({
      id: "renamed-storage-identity",
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-02T00:00:00.000Z",
      publishing: { optionalExtension: undefined },
    }))
    const changed = await documentRevision(document({ title: "New title" }))
    expect(first).toBe(metadataOnly)
    expect(changed).not.toBe(first)
    expect(first).toMatch(/^sha256:[a-f0-9]{64}$/)
  })

  it("hashes byte views without depending on their backing buffer offsets", async () => {
    const backing = new Uint8Array([0, 1, 2, 3, 4])
    const slice = backing.subarray(1, 4)
    expect(await digestBytes(slice)).toBe(await digestBytes(new Uint8Array([1, 2, 3])))
  })
})
