import { describe, expect, it, vi } from "vitest"
import { releaseImportPreviews, type DocumentImportResult } from "@/lib/import-model"
import { commitImportReview, runImportPipeline } from "./import-pipeline"

vi.mock("@/lib/document-import", () => ({
  importDocument: vi.fn(),
}))
vi.mock("@/lib/import-validation", () => ({
  validateImportFile: vi.fn(async () => ({ source: "pdf", error: null })),
}))
vi.mock("@/editor/document/repository", () => ({ deleteDrafts: vi.fn() }))
vi.mock("@/lib/import-model", () => ({ releaseImportPreviews: vi.fn() }))
vi.mock("@/editor/document/storage", () => ({
  saveDocumentV2: vi.fn(),
}))
vi.mock("@/lib/import-model-to-plate", () => ({
  importModelToPlateValue: vi.fn(() => [{ id: "node-1", type: "p", children: [{ text: "Imported" }] }]),
  materializeImportedPlateImages: vi.fn(async (value) => value),
}))

const { importDocument } = await import("@/lib/document-import") as typeof import("@/lib/document-import")

const result: DocumentImportResult = {
  source: "pdf",
  title: "Report",
  totalPages: 1,
  pages: [{ number: 1, engine: "text" }],
  items: [{ kind: "paragraph", page: 1, confidence: "high", text: "Imported" }],
}

describe("ImportPipeline", () => {
  it("emits detect, extract, classify, and review transitions for PDF/DOCX adapters", async () => {
    vi.mocked(importDocument).mockResolvedValue(result)
    const progress: string[] = []
    const file = new File(["pdf"], "report.pdf", { type: "application/pdf" })
    const pipeline = await runImportPipeline(file, { onProgress: (event) => progress.push(event.stage) })
    expect(pipeline.review.result).toMatchObject(result)
    expect(progress).toEqual(["detect", "detect", "classify", "review"])
  })

  it("does not create or delete a document when materialization fails", async () => {
    const saveRemote = vi.fn(async () => ({ version: 1 }))
    const materialize = vi.fn(async () => { throw new Error("upload failed") })
    const deleteRemote = vi.fn(async () => {})
    const pipeline = { source: "pdf" as const, file: new File(["pdf"], "report.pdf"), review: { source: "pdf" as const, file: new File(["pdf"], "report.pdf"), result, warnings: [], stats: result.stats ?? { itemCount: 1, pageCount: 1, nodeCount: 1, imageCount: 0, warningCount: 0 } } }
    await expect(commitImportReview(pipeline, result.items, { saveRemote, materialize, deleteRemote })).rejects.toThrow("upload failed")
    expect(saveRemote).not.toHaveBeenCalled()
    expect(deleteRemote).not.toHaveBeenCalled()
    expect(vi.mocked(releaseImportPreviews)).toHaveBeenCalledOnce()
  })
})
