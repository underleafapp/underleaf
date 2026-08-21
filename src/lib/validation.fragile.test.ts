import { describe, expect, it } from "vitest"
import {
  CURRENT_FORMAT_VERSION,
  validateUnderleafFile,
} from "./validation"

function minimal(version: unknown, overrides: Record<string, unknown> = {}) {
  return {
    format: "underleaf",
    version,
    title: "Legacy",
    blocks: [],
    pdfOptions: {},
    images: {},
    metadata: { createdAt: 1, updatedAt: 2 },
    ...overrides,
  }
}

describe("underleaf migration fragile edges", () => {
  it("fully migrates v1 through every intermediate version to current", () => {
    const result = validateUnderleafFile(minimal(1))

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.version).toBe(CURRENT_FORMAT_VERSION)
      expect(result.data.variables).toEqual([])
      expect(result.data.pdfOptions.pageNumbers).toBe(true)
    }
  })

  it("fully migrates v2 to current and adds the v3 variables field", () => {
    const result = validateUnderleafFile(minimal(2))

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.version).toBe(CURRENT_FORMAT_VERSION)
      expect(result.data.variables).toEqual([])
    }
  })

  it("preserves existing variables while migrating v2", () => {
    const variables = [{ key: "course", value: "CS101" }]
    const result = validateUnderleafFile(minimal(2, { variables }))

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.version).toBe(CURRENT_FORMAT_VERSION)
      expect(result.data.variables).toEqual(variables)
    }
  })

  it("does not mutate the caller's legacy object during migration", () => {
    const raw = minimal(1)
    const before = structuredClone(raw)

    const result = validateUnderleafFile(raw)

    expect(result.valid).toBe(true)
    expect(raw).toEqual(before)
  })

  it("rejects fractional, string, NaN, and infinite versions", () => {
    for (const version of [1.5, "4", Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = validateUnderleafFile(minimal(version))
      expect(result.valid).toBe(false)
    }
  })

  it("rejects malformed image maps before deserialization can touch them", () => {
    for (const images of [null, [], { image1: 123 }]) {
      const result = validateUnderleafFile(minimal(4, { images }))
      expect(result.valid).toBe(false)
    }
  })

  it("rejects metadata timestamps that are strings or non-finite numbers", () => {
    const badMetadata = [
      { createdAt: "1", updatedAt: 2 },
      { createdAt: 1, updatedAt: Number.NaN },
      { createdAt: Number.POSITIVE_INFINITY, updatedAt: 2 },
    ]

    for (const metadata of badMetadata) {
      expect(validateUnderleafFile(minimal(4, { metadata })).valid).toBe(false)
    }
  })
})
