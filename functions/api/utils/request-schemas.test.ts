// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  draftIdSchema,
  parseQuery,
  parseRouteParam,
  sessionIdSchema,
  sessionListQuerySchema,
  uploadIdSchema,
} from "./request-schemas"

describe("request boundary schemas", () => {
  it("bounds session pagination and preserves the existing defaults", () => {
    const parsed = parseQuery(
      new URLSearchParams("limit=99999&offset=999999999&draftId=draft_123"),
      sessionListQuerySchema,
    )

    expect(parsed).toEqual({
      success: true,
      data: { limit: 500, offset: 10_000, draftId: "draft_123" },
    })
  })

  it("normalizes missing pagination values", () => {
    const parsed = parseQuery(new URLSearchParams(), sessionListQuerySchema)
    expect(parsed).toEqual({ success: true, data: { limit: 100, offset: 0 } })
  })

  it("rejects malformed IDs and wildcard route params", () => {
    expect(draftIdSchema.safeParse("draft-1").success).toBe(true)
    expect(draftIdSchema.safeParse("../secrets").success).toBe(false)
    expect(sessionIdSchema.safeParse("").success).toBe(false)
    expect(uploadIdSchema.safeParse("not-an-upload").success).toBe(false)

    expect(parseRouteParam({ id: ["session-1"] }, "id", sessionIdSchema)).toBeNull()
    expect(parseRouteParam({ id: "session-1" }, "id", sessionIdSchema)).toBe("session-1")
  })
})
