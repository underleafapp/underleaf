import { afterEach, describe, expect, it, vi } from "vitest"

import { requestInlineAi } from "./transforms"

describe("inline AI transform transport", () => {
  afterEach(() => {
    delete (window as unknown as { underleafDesktop?: unknown }).underleafDesktop
    vi.unstubAllGlobals()
  })

  it("includes the desktop session cookie for the legacy transform entry point", async () => {
    ;(window as unknown as { underleafDesktop?: unknown }).underleafDesktop = {}
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: "rewritten" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(requestInlineAi("source", { action: "rewrite" })).resolves.toBe("rewritten")
    expect(fetchMock).toHaveBeenCalledWith(
      "https://underleaf.xyz/api/inline-ai",
      expect.objectContaining({ credentials: "include" }),
    )
  })
})
