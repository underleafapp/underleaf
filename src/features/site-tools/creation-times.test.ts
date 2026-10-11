import { describe, expect, it } from "vitest"
import type { UnderleafDocument } from "@/editor/document/schema"
import { stabilizeCreationTimes } from "./creation-times"

describe("creation save receipts", () => {
  it("preserves original request timestamps across retries and isolates account identities", () => {
    const document = { id: crypto.randomUUID(), createdAt: "2026-10-11T01:00:00.000Z", updatedAt: "2026-10-11T01:00:00.000Z", content: [] } as unknown as UnderleafDocument
    const first = stabilizeCreationTimes(document, "owner-a")
    const later = { ...document, createdAt: "2026-10-11T02:00:00.000Z", updatedAt: "2026-10-11T02:00:00.000Z" }
    const replay = stabilizeCreationTimes(later, "owner-a")
    expect(replay.createdAt).toBe(first.createdAt)
    expect(replay.updatedAt).toBe(first.updatedAt)
    expect(later.updatedAt).toBe("2026-10-11T02:00:00.000Z")
    expect(stabilizeCreationTimes(later, "owner-b").updatedAt).toBe(later.updatedAt)
  })
})
