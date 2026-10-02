import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"

import type { DocumentImportResult } from "@/lib/import-model"

import {
  mockDeleteLocalDocumentV2,
  mockCompleteImportReview,
  mockImportDocument,
  mockIsDesktop,
  mockNavigate,
  mockSaveLocalDocumentV2,
  mockToast,
  renderHome,
  resetHomeTestState,
} from "./-home-test-harness"

beforeEach(resetHomeTestState)

describe("DocumentsPage PDF import", () => {
  function sampleResult(): DocumentImportResult {
    return {
      source: "pdf",
      items: [
        { kind: "paragraph", page: 1, confidence: "high", engine: "text", text: "Imported body text" },
      ],
      title: "Scanned Doc",
      totalPages: 2,
      pages: [
        { number: 1, engine: "vision" },
        { number: 2, engine: "vision" },
      ],
    }
  }

  it("extracts structure and imports the draft after review", async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/my documents/i)).toBeInTheDocument()
    })
    mockImportDocument.mockResolvedValue(sampleResult())
    const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

    fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })

    await waitFor(() => {
      expect(mockImportDocument).toHaveBeenCalledWith(pdf, expect.objectContaining({
        localOcr: true,
      }))
    })
    await waitFor(() => {
      expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText("Import as new draft"))

    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith('Imported "Scanned Doc"')
    })
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/new" }))
    expect(mockToast.error).not.toHaveBeenCalled()
  })

  it("preserves existing files when native import creation fails", async () => {
    mockIsDesktop.mockReturnValue(true)
    mockSaveLocalDocumentV2.mockRejectedValue(new Error("create failed"))
    await renderHome()
    mockImportDocument.mockResolvedValue(sampleResult())
    const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

    fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
    await waitFor(() => expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument())
    fireEvent.click(screen.getByText("Import as new draft"))

    await waitFor(() => expect(mockSaveLocalDocumentV2).toHaveBeenCalled())
    expect(mockDeleteLocalDocumentV2).not.toHaveBeenCalled()
  })

  it("saves a finalized native import in one create", async () => {
    mockIsDesktop.mockReturnValue(true)
    mockSaveLocalDocumentV2.mockResolvedValue({ version: 1, filePath: "/tmp/imported-once.underleaf" })
    await renderHome()
    mockImportDocument.mockResolvedValue(sampleResult())
    const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

    fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
    await waitFor(() => expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument())
    fireEvent.click(screen.getByText("Import as new draft"))

    await waitFor(() => expect(mockSaveLocalDocumentV2).toHaveBeenCalledTimes(1))
    expect(mockSaveLocalDocumentV2).toHaveBeenCalledWith(expect.any(Object))
  })

  it("keeps the review dialog open when saving the new draft fails", async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/my documents/i)).toBeInTheDocument()
    })
    mockImportDocument.mockResolvedValue(sampleResult())
    const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

    fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
    await waitFor(() => {
      expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
    })

    mockCompleteImportReview.mockRejectedValueOnce(new Error("boom"))
    fireEvent.click(screen.getByText("Import as new draft"))
    await waitFor(() => {
      expect(screen.getByText("Could not import the document. Please try again.")).toBeInTheDocument()
    })
    // The dialog stays open for a retry instead of silently closing.
    expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(mockToast.success).not.toHaveBeenCalled()
  })

  it("shows an error when nothing could be extracted", async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/my documents/i)).toBeInTheDocument()
    })
    mockImportDocument.mockResolvedValue({
      source: "pdf",
      items: [],
      title: "Scanned Doc",
      totalPages: 1,
      pages: [{ number: 1, engine: "failed" }],
    })
    const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

    fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith("No content could be extracted from this PDF")
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})
