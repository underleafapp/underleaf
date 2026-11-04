import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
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

describe("headless Mermaid cache", () => {
  it("serves an unchanged diagram from disk without starting a browser", async () => {
    const cacheDirectory = await mkdtemp(path.join(tmpdir(), "underleaf-mermaid-cache-"))
    const first = new HeadlessMermaidRenderer({ timeoutMs: 20_000, cacheDirectory })
    // Any launch attempt fails here, so only a cache hit can succeed.
    const offline = new HeadlessMermaidRenderer({ timeoutMs: 20_000, cacheDirectory, executablePath: path.join(cacheDirectory, "missing-chromium") })
    try {
      const rendered = await first.render("flowchart LR; A --> B", "default")
      expect(await readdir(cacheDirectory)).toHaveLength(1)

      await expect(offline.render("  flowchart LR; A --> B\n", "default")).resolves.toEqual(rendered)
      await expect(offline.render("flowchart LR; A --> B", "dark")).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
      await expect(offline.render("flowchart LR; A --> C", "default")).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
    } finally {
      await first.close()
      await offline.close()
      await rm(cacheDirectory, { recursive: true, force: true })
    }
  }, 40_000)
})
