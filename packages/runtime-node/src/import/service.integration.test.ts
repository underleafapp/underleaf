import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { createCanvas, GlobalFonts } from "@napi-rs/canvas"
import { launchMermaidBrowser } from "../render/mermaid-browser"
import { runImportWorker } from "./worker-client"
import { FileImportReviewStore } from "./review-store"
import { createNodeImportService } from "./service"

const encoder = new TextEncoder()
const embeddedPng = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
))
const roots: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "underleaf-import-review-"))
  roots.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe("Node import review lifecycle", () => {
  it("imports semantic HTML through the isolated worker and captures embedded image bytes", async () => {
    const directory = await temporaryDirectory()
    const service = createNodeImportService({
      reviews: new FileImportReviewStore(directory),
      principalId: () => "local:/workspace",
      commit: async () => { throw new Error("Preview coverage must not commit the import.") },
    })
    const html = `<!doctype html><html><body><h1>Imported HTML heading</h1><p>Visible HTML paragraph</p>
      <table><tbody><tr><th>Quarter</th><th>Revenue</th></tr><tr><td>Q1</td><td>42</td></tr></tbody></table>
      <img alt="Embedded preview" src="data:image/png;base64,${Buffer.from(embeddedPng).toString("base64")}">
    </body></html>`

    try {
      const review = await service.preview({
        source: { fileName: "semantic-report.html", mimeType: "text/html", bytes: encoder.encode(html) },
      })
      const content = JSON.stringify(review.candidate.content)
      expect(review.candidate.title).toBe("semantic-report")
      expect(content).toContain("Imported HTML heading")
      expect(content).toContain("Visible HTML paragraph")
      expect(content).toContain("Quarter")
      expect(content).toContain("42")
      expect(review.assets).toHaveLength(1)
      expect(review.assets[0]).toMatchObject({ mimeType: "image/png", sha256: expect.stringMatching(/^[a-f0-9]{64}$/) })
      expect(review.candidate.content.some((node) => node.type === "table")).toBe(true)
    } finally {
      await service.close()
    }
  })

  it("runs local OCR with bundled language data and leaves the caller's directory untouched", async () => {
    const root = await temporaryDirectory()
    const projectDirectory = join(root, "read-only-project")
    await mkdir(projectDirectory)
    const originalDirectory = process.cwd()
    const fontDirectory = resolve(import.meta.dirname, "../../../../public/fonts")
    const fontPath = join(fontDirectory, "catalog", "ibm-plex-sans", "bold.ttf")
    const fontKey = GlobalFonts.registerFromPath(fontPath, "Underleaf OCR Fixture")
    if (!fontKey) throw new Error("The OCR fixture font could not be registered.")
    const canvas = createCanvas(1_600, 400)
    const context = canvas.getContext("2d")
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = "#000000"
    context.font = "bold 104px \"Underleaf OCR Fixture\""
    context.fillText("LOCAL OCR CACHE TEST", 48, 245)
    const imageBytes = Uint8Array.from(canvas.toBuffer("image/png"))
    canvas.width = 0
    canvas.height = 0

    try {
      process.chdir(projectDirectory)
      // A one-image "scan" printed by Chromium, so OCR is the only way to read its text.
      const browser = await launchMermaidBrowser(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
      let pdf: { bytes: Uint8Array }
      try {
        const page = await browser.newPage()
        await page.setContent(`<style>@page{size:420pt 120pt;margin:0}body{margin:0}img{display:block;width:420pt}</style><img src="data:image/png;base64,${Buffer.from(imageBytes).toString("base64")}">`)
        pdf = { bytes: new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true })) }
      } finally {
        await browser.close()
      }

      const imported = await runImportWorker("pdf-worker", {
        fileName: "scan.pdf",
        bytes: pdf.bytes,
        localOcr: true,
      }, undefined, 90_000)

      expect(imported.diagnostics.some(({ code }) => code === "pdf-local-ocr-review")).toBe(true)
      expect(imported.items.some(({ item }) => item.engine === "local-ocr" && item.kind === "paragraph" && item.text.toUpperCase().includes("OCR"))).toBe(true)
      expect(await readdir(projectDirectory)).toEqual([])
    } finally {
      process.chdir(originalDirectory)
      GlobalFonts.remove(fontKey)
    }
  }, 150_000)

  it("persists stable review metadata across service restarts and commits selected content", async () => {
    const directory = await temporaryDirectory()
    const destination = { kind: "local" as const, path: join(directory, "imported.underleaf.json") }
    const createdAt = Date.parse("2026-10-11T04:00:00.000Z")
    let now = createdAt
    const reviews = new FileImportReviewStore(directory, () => now)
    const committed: string[] = []
    const principalId = () => "local:/workspace"
    const first = createNodeImportService({
      reviews,
      now: () => createdAt,
      principalId,
      commit: async (review, request) => {
        committed.push(request.operationId)
        expect(review.createdAt).toBe(new Date(createdAt).toISOString())
        expect(review.candidate.content).toHaveLength(1)
        return { target: { kind: "local", path: destination.path }, revision: `sha256:${"a".repeat(64)}` }
      },
    })

    const preview = await first.preview({
      source: {
        fileName: "quarterly-notes.md",
        mimeType: "text/markdown",
        bytes: encoder.encode("# Quarterly notes\n\nFirst section\n\n## Follow-up\n\nSecond section"),
      },
      destination,
      options: {},
    })
    await first.close()

    expect(preview.createdAt).toBe("2026-10-11T04:00:00.000Z")
    expect(preview.converterVersion).toBe("1")
    expect(preview.settingsDigest).toMatch(/^sha256:[a-f0-9]{64}$/)
    expect(preview.principalId).toBe("local:/workspace")
    expect(preview.candidate.content.length).toBeGreaterThan(1)

    now = createdAt + 1_000
    const resumed = createNodeImportService({
      reviews: new FileImportReviewStore(directory, () => now),
      now: () => createdAt + 1_000,
      principalId,
      commit: async (review, request) => {
        committed.push(request.operationId)
        expect(review.createdAt).toBe("2026-10-11T04:00:00.000Z")
        expect(review.candidate.content).toHaveLength(1)
        return { target: { kind: "local", path: destination.path }, revision: `sha256:${"b".repeat(64)}` }
      },
    })

    const firstPage = await resumed.readReview(preview.reviewId, { offset: 0, limit: 1 })
    expect(firstPage.candidate.content).toHaveLength(1)
    expect(firstPage.pagination).toEqual({ offset: 0, limit: 1, totalItems: preview.candidate.content.length, hasMore: true })
    expect(firstPage.createdAt).toBe(preview.createdAt)

    const selected = preview.candidate.content.at(-1)
    if (!selected?.id) throw new Error("The Markdown importer did not create a stable top-level item ID.")
    const result = await resumed.commit({
      reviewId: preview.reviewId,
      sourceDigest: preview.sourceDigest,
      operationId: "import-selected-section",
      destination,
      selectedItemIds: [selected.id],
    })
    expect(result.target).toEqual({ kind: "local", path: destination.path })
    expect(committed).toEqual(["import-selected-section"])
    now = Date.parse(preview.expiresAt)
    await expect(resumed.readReview(preview.reviewId)).rejects.toMatchObject({ code: "TARGET_NOT_FOUND" })
    await resumed.close()
  })

  it("rejects a review when a different workspace reads it", async () => {
    const directory = await temporaryDirectory()
    let currentPrincipal = "local:/workspace-a"
    const destination = { kind: "local" as const, path: "created.underleaf" }
    const service = createNodeImportService({
      reviews: new FileImportReviewStore(directory),
      principalId: () => currentPrincipal,
      commit: async () => ({ target: { kind: "local", path: "created.underleaf" }, revision: `sha256:${"a".repeat(64)}` }),
    })

    const review = await service.preview({
      source: { fileName: "notes.md", mimeType: "text/markdown", bytes: encoder.encode("A private note") },
      destination,
    })
    expect(review.principalId).toBe("local:/workspace-a")

    currentPrincipal = "local:/workspace-b"
    await expect(service.readReview(review.reviewId)).rejects.toMatchObject({ code: "FORBIDDEN" })
    await service.close()
  })

  it("rejects a commit that changes a destination bound at preview", async () => {
    const directory = await temporaryDirectory()
    const service = createNodeImportService({
      reviews: new FileImportReviewStore(directory),
      principalId: () => "local:/workspace",
      commit: async () => {
        throw new Error("A mismatched destination must be rejected before commit.")
      },
    })
    const review = await service.preview({
      source: { fileName: "notes.md", mimeType: "text/markdown", bytes: encoder.encode("A note") },
      destination: { kind: "local", path: join(directory, "first.underleaf.json") },
    })

    await expect(service.commit({
      reviewId: review.reviewId,
      sourceDigest: review.sourceDigest,
      operationId: "wrong-destination",
      destination: { kind: "local", path: join(directory, "second.underleaf.json") },
    })).rejects.toMatchObject({ code: "WRONG_TARGET" })
    await service.close()
  })
})
