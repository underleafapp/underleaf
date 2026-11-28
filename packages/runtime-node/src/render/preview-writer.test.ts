import { describe, expect, it, vi } from "vitest"
import { createPreviewWriter, previewPathFor } from "./preview-writer"

function fakeRuntime(outcomes: ("succeeded" | "failed")[]) {
  let job = 0
  const writes: string[] = []
  const cancelled: string[] = []
  const runtime = {
    render: { start: vi.fn(async () => ({ jobId: `job-${++job}`, status: "queued" })) },
    jobs: {
      wait: vi.fn(async ({ jobId }: { jobId: string }) => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        const status = outcomes.shift() ?? "succeeded"
        return { jobId, status, artifacts: status === "succeeded" ? [{ id: `artifact-${jobId}` }] : [], diagnostics: status === "failed" ? [{ severity: "error", message: "Typst error" }] : [] }
      }),
      cancel: vi.fn(async ({ jobId }: { jobId: string }) => { cancelled.push(jobId) }),
      writeArtifact: vi.fn(async ({ destinationPath }: { destinationPath: string }) => { writes.push(destinationPath) }),
    },
  }
  return { runtime: runtime as never, writes, cancelled, start: runtime.render.start }
}

describe("preview writer", () => {
  it("names the PDF beside the document", () => {
    expect(previewPathFor("/p/report.underleaf")).toBe("/p/report.pdf")
  })

  it("debounces bursts of writes into one render", async () => {
    const fake = fakeRuntime([])
    const previews = createPreviewWriter(fake.runtime, { debounceMs: 20 })
    for (let index = 0; index < 5; index++) previews.schedule("/p/report.underleaf")
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(fake.start).toHaveBeenCalledTimes(1)
    expect(fake.writes).toEqual(["/p/report.pdf"])
    previews.close()
  })

  it("cancels a render in progress when a newer one starts", async () => {
    const fake = fakeRuntime([])
    const previews = createPreviewWriter(fake.runtime, { debounceMs: 0 })
    const first = previews.renderNow("/p/report.underleaf")
    await new Promise((resolve) => setTimeout(resolve, 1))
    const second = previews.renderNow("/p/report.underleaf")
    await Promise.all([first, second])
    expect(fake.cancelled).toEqual(["job-1"])
    expect(fake.writes).toEqual(["/p/report.pdf"])
  })

  it("reports a failed render without throwing and clears it after a success", async () => {
    const fake = fakeRuntime(["failed", "succeeded"])
    const previews = createPreviewWriter(fake.runtime)
    await expect(previews.renderNow("/p/report.underleaf")).resolves.toMatchObject({ error: "Typst error" })
    await expect(previews.renderNow("/p/report.underleaf")).resolves.not.toHaveProperty("error")
  })
})
