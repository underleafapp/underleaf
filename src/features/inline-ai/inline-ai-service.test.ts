import { describe, expect, it, vi } from "vitest"
import { createInlineAiService } from "./inline-ai-service"

describe("inline AI service", () => {
  it("sends the shared request contract and parses typed responses", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: "rewritten" }), { status: 200 }))
    const service = createInlineAiService({ fetchImpl, endpoint: "/inline" })
    await expect(service.run({ text: "text", action: "rewrite", context: "text", prompt: "clearer" })).resolves.toEqual({ result: "rewritten" })
    expect(fetchImpl).toHaveBeenCalledWith("/inline", expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      body: JSON.stringify({ text: "text", action: "rewrite", context: "text", prompt: "clearer" }),
    }))
  })

  it("includes the desktop session cookie when calling a cross-origin API", async () => {
    const desktop = window as unknown as { underleafDesktop?: unknown }
    desktop.underleafDesktop = {}
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: "rewritten" }), { status: 200 }))
    const service = createInlineAiService({ fetchImpl, endpoint: "https://underleaf.xyz/api/inline-ai" })

    await service.run({ text: "text", action: "rewrite", context: "text" })

    expect(fetchImpl).toHaveBeenCalledWith("https://underleaf.xyz/api/inline-ai", expect.objectContaining({ credentials: "include" }))
    delete desktop.underleafDesktop
  })

  it("surfaces server error details", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Rejected", detail: "bad input" }), { status: 422 }))
    const service = createInlineAiService({ fetchImpl, endpoint: "/inline" })
    await expect(service.run({ text: "", action: "custom", context: "math" })).rejects.toThrow("Rejected: bad input")
  })
})
