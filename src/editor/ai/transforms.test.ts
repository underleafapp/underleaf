import { afterEach, describe, expect, it, vi } from "vitest"

import { requestInlineAi } from "./transforms"

describe("inline AI transform transport", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("sends the same-origin session cookie for the legacy transform entry point", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: "rewritten" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(requestInlineAi("source", { action: "rewrite" })).resolves.toBe("rewritten")
    expect(fetchMock).toHaveBeenCalledWith(
      `${window.location.origin}/api/inline-ai`,
      expect.objectContaining({ credentials: "same-origin" }),
    )
  })
})
