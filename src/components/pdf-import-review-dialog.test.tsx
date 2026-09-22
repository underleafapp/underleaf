import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { PdfImportReviewDialog } from "./pdf-import-review-dialog"
import type { PdfImportResult } from "@/lib/import-model"

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
  Document: ({ children }: { children?: React.ReactNode }) => <div data-testid="pdf-document">{children}</div>,
  Page: ({ pageNumber }: { pageNumber: number }) => <div data-testid={`pdf-page-${pageNumber}`} />,
}))

const file = new File(["pdf"], "report.pdf", { type: "application/pdf" })

function result(overrides: Partial<PdfImportResult> = {}): PdfImportResult {
  return {
    title: "report",
    totalPages: 2,
    items: [
      { kind: "paragraph", page: 1, confidence: "high", engine: "text", text: "Original paragraph" },
    ],
    pages: [
      { number: 1, engine: "text" },
      { number: 2, engine: "failed", confidence: "low", warnings: ["No selectable text layer was found."] },
    ],
    ...overrides,
  }
}

describe("PdfImportReviewDialog", () => {
  it("edits an extracted text item before applying", async () => {
    const onNewDraft = vi.fn()
    render(<PdfImportReviewDialog open file={file} result={result()} onCancel={vi.fn()} onNewDraft={onNewDraft} />)

    fireEvent.click(screen.getByRole("button", { name: "Edit Paragraph" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Corrected paragraph" } })
    fireEvent.click(screen.getByRole("button", { name: /Save/ }))
    fireEvent.click(screen.getByRole("button", { name: "Import as new draft" }))

    await waitFor(() => expect(onNewDraft).toHaveBeenCalledWith(
      [expect.objectContaining({ kind: "paragraph", text: "Corrected paragraph" })],
      { insertPageBreaks: true },
    ))
  })

  it("retries a failed page with AI reconstruction", async () => {
    const onRetryPage = vi.fn().mockResolvedValue(undefined)
    render(<PdfImportReviewDialog open file={file} result={result()} onCancel={vi.fn()} onNewDraft={vi.fn()} onRetryPage={onRetryPage} />)

    fireEvent.change(screen.getByLabelText("Source page"), { target: { value: "2" } })
    fireEvent.click(screen.getByRole("button", { name: "Retry with AI" }))

    await waitFor(() => expect(onRetryPage).toHaveBeenCalledWith(2))
  })

  it("windows the page strips and reveals the selected page", () => {
    const pages = Array.from({ length: 30 }, (_, i) => ({ number: i + 1, engine: "text" as const }))
    const items = Array.from({ length: 30 }, (_, i) => ({
      kind: "paragraph" as const,
      page: i + 1,
      confidence: "high" as const,
      engine: "text" as const,
      text: `Page ${i + 1} body`,
    }))
    const { queryAllByTestId } = render(
      <PdfImportReviewDialog open file={file} result={result({ totalPages: 30, pages, items })} onCancel={vi.fn()} onNewDraft={vi.fn()} />,
    )

    // Only the initial window of strips renders; later pages wait for a
    // scroll (sentinel) or an explicit selection.
    expect(queryAllByTestId("pdf-page-1").length).toBeGreaterThan(0)
    expect(queryAllByTestId("pdf-page-5").length).toBeGreaterThan(0)
    expect(queryAllByTestId("pdf-page-20")).toHaveLength(0)

    fireEvent.change(screen.getByLabelText("Source page"), { target: { value: "20" } })
    expect(queryAllByTestId("pdf-page-20").length).toBeGreaterThan(0)
    expect(queryAllByTestId("pdf-page-21")).toHaveLength(0)
  })

  it("shows the commit error and re-enables the buttons when saving fails", async () => {
    const onNewDraft = vi.fn().mockRejectedValue(new Error("Server is down"))
    const onCancel = vi.fn()
    render(<PdfImportReviewDialog open file={file} result={result()} onCancel={onCancel} onNewDraft={onNewDraft} />)

    fireEvent.click(screen.getByRole("button", { name: "Import as new draft" }))
    await waitFor(() => expect(screen.getByText("Could not import the document. Please try again.")).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Import as new draft" })).not.toBeDisabled()
    expect(screen.getByRole("button", { name: "Cancel" })).not.toBeDisabled()
    expect(onCancel).not.toHaveBeenCalled()
  })
})
