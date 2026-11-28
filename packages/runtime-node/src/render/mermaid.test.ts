import path from "node:path"
import { tmpdir } from "node:os"
import { describe, expect, it } from "vitest"
import { documentMermaidLook } from "@underleaf/document-export/mermaid-svg"
import { HeadlessMermaidRenderer } from "./mermaid"

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

describe("Mermaid rendering in the CLI", () => {
  it("draws a diagram without starting a browser", async () => {
    // Any launch attempt would fail here, so the render must not need one.
    const renderer = new HeadlessMermaidRenderer({ executablePath: path.join(tmpdir(), "missing-chromium") })
    const rendered = await renderer.render("flowchart LR; A[Source] --> B[PDF]", "default", undefined, documentMermaidLook({}))
    expect(rendered.mimeType).toBe("image/svg+xml")
    const svg = decode(rendered.bytes)
    expect(svg).toContain(">Source<")
    expect(svg).not.toContain("var(")
  })

  it("reports bad source and cancellation with their codes", async () => {
    const renderer = new HeadlessMermaidRenderer()
    await expect(renderer.render("  ", "default")).rejects.toMatchObject({ code: "INVALID_INPUT" })
    await expect(renderer.render("flowchart LR\n  A -->", "default")).rejects.toMatchObject({ code: "RENDER_FAILED" })
    const controller = new AbortController()
    controller.abort(new Error("stop"))
    await expect(renderer.render("flowchart LR; A --> B", "default", { signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" })
  })
})
