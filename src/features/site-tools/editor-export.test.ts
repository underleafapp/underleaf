import { beforeEach, describe, expect, it, vi } from "vitest"
import { Blob } from "node:buffer"
import { resetDocumentStore } from "@/editor/document/store"
import { useUploadStore } from "@/lib/upload-store"
import type { LiveEditorBinding } from "./runtime"
import { exportLiveDocument } from "./editor-export"

const mocks = vi.hoisted(() => ({ compile: vi.fn(), job: vi.fn(), download: vi.fn(), quota: vi.fn() }))
vi.mock("@/editor/export/typst/compile", () => ({ compilePlateToPdf: mocks.compile }))
vi.mock("@/editor/export/export-job", () => ({ createExportJob: mocks.job }))
vi.mock("@/lib/file-download", () => ({ downloadBlob: mocks.download }))
vi.mock("@/lib/payments", () => ({ checkDocxExport: mocks.quota }))

function editor() {
  let revision = "doc:1"
  const binding: LiveEditorBinding = {
    isCurrent: () => true,
    service: {} as LiveEditorBinding["service"],
    port: { read: () => ({ documentId: "doc", revision, writable: true, snapshot: { title: "Live edits", content: [{ id: "p1", type: "p", children: [{ text: "unsaved text" }] }], publishing: {}, variables: [] } }), apply: vi.fn(), save: vi.fn(), compile: vi.fn() },
  }
  return { binding, change: () => { revision = "doc:2" } }
}
const request = { documentId: "doc", expectedRevision: "doc:1", format: "pdf" as const, download: false }

beforeEach(() => {
  vi.clearAllMocks()
  resetDocumentStore()
  useUploadStore.setState({ uploads: {} })
  mocks.compile.mockResolvedValue({ pdf: new Uint8Array([37, 80, 68, 70]), diagnostics: [] })
  mocks.job.mockResolvedValue({ blob: new Blob(["%PDF"], { type: "application/pdf" }), filename: "Live_edits.pdf" })
  mocks.quota.mockResolvedValue({ allowed: true })
})

describe("verified live document artifacts", () => {
  it("exports unsaved native content through the real adapter boundary and returns exact bytes", async () => {
    const { binding } = editor()
    const result = await exportLiveDocument(binding, request)
    expect(mocks.compile.mock.calls[0][0][0].children).toEqual([{ text: "unsaved text" }])
    expect(result).toMatchObject({ success: true, filename: "Live_edits.pdf", byteLength: 4, bytesBase64: "JVBERg==", downloadInitiated: false })
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it("does not return or download a PDF after the user edits during compilation", async () => {
    const { binding, change } = editor()
    mocks.compile.mockImplementation(async () => { change(); return { pdf: new Uint8Array([1]), diagnostics: [] } })
    await expect(exportLiveDocument(binding, { ...request, download: true })).rejects.toThrow("document changed")
    expect(mocks.job).not.toHaveBeenCalled()
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it("respects Word export entitlement and pending image uploads", async () => {
    const { binding } = editor()
    mocks.quota.mockResolvedValue({ allowed: false })
    await expect(exportLiveDocument(binding, { ...request, format: "docx" })).rejects.toThrow("quota")
    expect(mocks.job).not.toHaveBeenCalled()
    useUploadStore.getState().startUpload("image", "draft-image")
    await expect(exportLiveDocument(binding, request)).rejects.toThrow("uploads")
    expect(mocks.compile).not.toHaveBeenCalled()
  })

  it("rejects oversized files before transferring or initiating download", async () => {
    const { binding } = editor()
    mocks.job.mockResolvedValue({ blob: { size: 8 * 1024 * 1024 + 1 }, filename: "huge.pdf" })
    await expect(exportLiveDocument(binding, { ...request, download: true })).rejects.toThrow("8 MiB")
    expect(mocks.download).not.toHaveBeenCalled()
  })
})
