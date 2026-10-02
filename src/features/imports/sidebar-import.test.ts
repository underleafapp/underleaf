import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  deleteLocalDocumentV2: vi.fn(),
  importFileWithRegistry: vi.fn(),
  materializeImportedPlateImages: vi.fn(),
  releaseImportPreviews: vi.fn(),
  saveLocalDocumentV2: vi.fn(),
}))

vi.mock("@/editor/document/repository", () => ({ deleteDrafts: vi.fn() }))
vi.mock("@/editor/document/storage", () => ({
  deleteLocalDocumentV2: mocks.deleteLocalDocumentV2,
  saveDocumentV2: vi.fn(),
  saveLocalDocumentV2: mocks.saveLocalDocumentV2,
}))
vi.mock("@/lib/import-model-to-plate", () => ({
  importModelToPlateValue: () => [{ id: "node-1", type: "p", children: [{ text: "Imported" }] }],
  materializeImportedPlateImages: mocks.materializeImportedPlateImages,
}))
vi.mock("@/lib/import-model", () => ({ releaseImportPreviews: mocks.releaseImportPreviews }))
vi.mock("@/lib/utils", () => ({ genDraftId: () => "draft-1" }))
vi.mock("./import-registry", () => ({ importFileWithRegistry: mocks.importFileWithRegistry }))

import { importSidebarFile } from "./sidebar-import"

describe("importSidebarFile", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.importFileWithRegistry.mockResolvedValue({
      kind: "review",
      format: "pdf",
      file: new File(["pdf"], "report.pdf", { type: "application/pdf" }),
      result: { title: "Report", items: [{ kind: "text", text: "Imported" }] },
    })
    mocks.saveLocalDocumentV2.mockResolvedValue({ version: 1, filePath: "/documents/report.underleaf" })
    mocks.deleteLocalDocumentV2.mockResolvedValue(undefined)
  })

  it("commits finalized content once without post-save materialization or rollback", async () => {
    mocks.materializeImportedPlateImages.mockRejectedValue(new Error("materialization failed"))

    await expect(importSidebarFile(new File(["pdf"], "report.pdf"), { desktop: true }))
      .resolves.toBe("/documents/report.underleaf")

    expect(mocks.saveLocalDocumentV2).toHaveBeenCalledOnce()
    expect(mocks.materializeImportedPlateImages).not.toHaveBeenCalled()
    expect(mocks.deleteLocalDocumentV2).not.toHaveBeenCalled()
    expect(mocks.releaseImportPreviews).toHaveBeenCalledOnce()
  })

  it("does not delete an unacknowledged import and releases its previews", async () => {
    mocks.saveLocalDocumentV2.mockRejectedValueOnce(new Error("disk full"))
    await expect(importSidebarFile(new File(["pdf"], "report.pdf"), { desktop: true })).rejects.toThrow("disk full")
    expect(mocks.deleteLocalDocumentV2).not.toHaveBeenCalled()
    expect(mocks.releaseImportPreviews).toHaveBeenCalledOnce()
  })
})
