import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  deleteDrafts: vi.fn(),
  importFileWithRegistry: vi.fn(),
  materializeImportedPlateImages: vi.fn(),
  releaseImportPreviews: vi.fn(),
  saveDocumentV2: vi.fn(),
}))

vi.mock("@/editor/document/repository", () => ({ deleteDrafts: mocks.deleteDrafts }))
vi.mock("@/editor/document/storage", () => ({
  saveDocumentV2: mocks.saveDocumentV2,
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
    mocks.saveDocumentV2.mockResolvedValue({ version: 1 })
  })

  it("commits finalized content once without post-save materialization or rollback", async () => {
    mocks.materializeImportedPlateImages.mockRejectedValue(new Error("materialization failed"))

    await expect(importSidebarFile(new File(["pdf"], "report.pdf"), {}))
      .resolves.toBe("draft-1")

    expect(mocks.saveDocumentV2).toHaveBeenCalledOnce()
    expect(mocks.materializeImportedPlateImages).not.toHaveBeenCalled()
    expect(mocks.deleteDrafts).not.toHaveBeenCalled()
    expect(mocks.releaseImportPreviews).toHaveBeenCalledOnce()
  })

  it("does not delete an unacknowledged import and releases its previews", async () => {
    mocks.saveDocumentV2.mockRejectedValueOnce(new Error("quota exceeded"))
    await expect(importSidebarFile(new File(["pdf"], "report.pdf"), {})).rejects.toThrow("quota exceeded")
    expect(mocks.deleteDrafts).not.toHaveBeenCalled()
    expect(mocks.releaseImportPreviews).toHaveBeenCalledOnce()
  })
})
