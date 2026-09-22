import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"

const { loadDocumentV2Mock, compilePlateToPdfMock, warmTypstWorkerMock } = vi.hoisted(() => ({
  loadDocumentV2Mock: vi.fn(),
  compilePlateToPdfMock: vi.fn(),
  warmTypstWorkerMock: vi.fn(),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => ({}) }),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { plan: "premium" } }),
}))

vi.mock("@/lib/client-logger", () => ({ logger: { error: vi.fn() } }))
vi.mock("@/lib/sentry", () => ({ captureSentryException: vi.fn() }))
vi.mock("@/lib/report-compile", () => ({ reportCompileError: vi.fn() }))
vi.mock("@/editor/document/storage", () => ({ loadDocumentV2: loadDocumentV2Mock }))
vi.mock("@/editor/export/typst/compile", () => ({ compilePlateToPdf: compilePlateToPdfMock }))
vi.mock("@/editor/export/typst/worker-client", () => ({ warmTypstWorker: warmTypstWorkerMock }))
vi.mock("@/components/pdf-viewer", () => ({ PdfViewer: () => <div>PDF viewer</div> }))

import { PreviewPage } from "./preview"

const documentValue = {
  id: "first",
  title: "First document",
  content: [{ id: "p-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: {},
  variables: [],
}

describe("PreviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.title = "Underleaf · Beautiful Documents"
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:preview"),
      revokeObjectURL: vi.fn(),
    })
    compilePlateToPdfMock.mockResolvedValue({ pdf: new Uint8Array([1, 2, 3]) })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("clears a previous document title when the replacement preview cannot load", async () => {
    loadDocumentV2Mock
      .mockResolvedValueOnce({ ok: true, document: documentValue })
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })

    const view = render(<PreviewPage draftId="first" />)
    await screen.findByText("PDF viewer")
    expect(document.title).toBe("First document · Preview")

    view.rerender(<PreviewPage draftId="missing" />)

    expect(await screen.findByText("Document not found")).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe("Underleaf · Beautiful Documents"))
  })

  it("uses the default title when no document is specified", async () => {
    document.title = "Stale document · Preview"
    render(<PreviewPage />)

    expect(await screen.findByText("No document specified")).toBeInTheDocument()
    expect(document.title).toBe("Underleaf · Beautiful Documents")
  })

  it("removes the previous PDF when the document ID is cleared", async () => {
    loadDocumentV2Mock.mockResolvedValueOnce({ ok: true, document: documentValue })
    const view = render(<PreviewPage draftId="first" />)
    await screen.findByText("PDF viewer")

    view.rerender(<PreviewPage />)

    expect(await screen.findByText("No document specified")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview")
  })

  it("keeps unexpected exception details out of the UI", async () => {
    loadDocumentV2Mock.mockRejectedValueOnce(new Error("secret=/private/config"))
    render(<PreviewPage draftId="first" />)

    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    expect(screen.getByText("The preview could not be opened. Please try again.")).toBeInTheDocument()
    expect(screen.queryByText(/private\/config/)).not.toBeInTheDocument()
  })
})
