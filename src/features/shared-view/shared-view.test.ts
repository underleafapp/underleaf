import { describe, expect, it, vi } from "vitest"

import { fetchShare } from "./share-api"
import { formatUpdated } from "./shared-document-page"

describe("shared page", () => {
  it("asks only for well-formed share ids and reads a turned-off link as missing", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 404 }))
    expect(await fetchShare("../../api/account", fetcher as unknown as typeof fetch)).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    expect(await fetchShare("AbCdEfGhIjKlMnOp", fetcher as unknown as typeof fetch)).toBeNull()
    expect(fetcher).toHaveBeenCalledWith("/api/shares/AbCdEfGhIjKlMnOp", expect.anything())
    const failing = vi.fn(async () => new Response("", { status: 500 }))
    await expect(fetchShare("AbCdEfGhIjKlMnOp", failing as unknown as typeof fetch)).rejects.toThrow()
  })

  it("says when a share was updated in the reader's words", () => {
    const now = new Date(2026, 11, 18, 15)
    expect(formatUpdated(new Date(2026, 11, 18, 9).toISOString(), now)).toBe("today")
    expect(formatUpdated(new Date(2026, 11, 17, 23).toISOString(), now)).toBe("yesterday")
    expect(formatUpdated("not a date", now)).toBe("")
    expect(formatUpdated(new Date(2025, 0, 2).toISOString(), now)).toMatch(/2025/)
  })
})
