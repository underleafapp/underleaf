import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"

const { loadDocumentV2Mock, buildPrintViewMock } = vi.hoisted(() => ({
  loadDocumentV2Mock: vi.fn(),
  buildPrintViewMock: vi.fn(),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => ({}) }),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { plan: "premium" } }),
}))

vi.mock("@/lib/client-logger", () => ({ logger: { error: vi.fn() } }))
vi.mock("@/lib/sentry", () => ({ captureSentryException: vi.fn() }))
vi.mock("@/editor/document/storage", () => ({ loadDocumentV2: loadDocumentV2Mock }))
vi.mock("@/editor/export/print/print-view", () => ({ buildPrintView: buildPrintViewMock }))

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
    buildPrintViewMock.mockResolvedValue({ html: "<p>Hello</p>", diagnostics: [], sheetWidthPx: 794 })
  })

  afterEach(() => {
    cleanup()
  })

  it("clears a previous document title when the replacement preview cannot load", async () => {
    loadDocumentV2Mock
      .mockResolvedValueOnce({ ok: true, document: documentValue })
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })

    const view = render(<PreviewPage draftId="first" />)
    await screen.findByTitle("Print preview")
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

  it("removes the previous preview when the document ID is cleared", async () => {
    loadDocumentV2Mock.mockResolvedValueOnce({ ok: true, document: documentValue })
    const view = render(<PreviewPage draftId="first" />)
    await screen.findByTitle("Print preview")

    view.rerender(<PreviewPage />)

    expect(await screen.findByText("No document specified")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save PDF" })).toBeDisabled()
    expect(screen.queryByTitle("Print preview")).not.toBeInTheDocument()
  })

  it("keeps unexpected exception details out of the UI", async () => {
    loadDocumentV2Mock.mockRejectedValueOnce(new Error("secret=/private/config"))
    render(<PreviewPage draftId="first" />)

    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    expect(screen.getByText("The preview could not be opened. Please try again.")).toBeInTheDocument()
    expect(screen.queryByText(/private\/config/)).not.toBeInTheDocument()
  })
})
