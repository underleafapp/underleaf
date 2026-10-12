import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { HeadlessMermaidRenderer } from "./mermaid"

describe("headless Mermaid cancellation", () => {
  it("returns promptly when cancellation arrives during Chromium startup", async () => {
    const renderer = new HeadlessMermaidRenderer({ timeoutMs: 10_000 })
    const controller = new AbortController()
    const started = performance.now()

    try {
      const rendering = renderer.render("flowchart LR; A --> B", "default", { signal: controller.signal })
      controller.abort(new Error("cancel startup"))

      await expect(rendering).rejects.toMatchObject({ code: "CANCELLED" })
      expect(performance.now() - started).toBeLessThan(1_000)
    } finally {
      await renderer.close()
    }
  }, 20_000)
})
