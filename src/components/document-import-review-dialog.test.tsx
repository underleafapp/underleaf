import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { DocumentImportReviewDialog } from "./document-import-review-dialog"
import type { DocumentImportResult } from "@/lib/import-model"

const file = new File(["docx"], "report.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })

const result: DocumentImportResult = {
  source: "docx",
  title: "report",
  totalPages: 1,
  pages: [{ number: 1, engine: "docx" }],
  items: [{ kind: "paragraph", page: 1, confidence: "high", engine: "docx", text: "Imported paragraph" }],
}

describe("DocumentImportReviewDialog", () => {
  it("commits a DOCX import through the shared new-draft action", async () => {
    const onNewDraft = vi.fn().mockResolvedValue(undefined)

    render(<DocumentImportReviewDialog open file={file} result={result} onCancel={vi.fn()} onNewDraft={onNewDraft} />)
    fireEvent.click(screen.getByTestId("import-new-draft"))

    await waitFor(() => expect(onNewDraft).toHaveBeenCalledWith(
      [expect.objectContaining({ kind: "paragraph", text: "Imported paragraph" })],
      { insertPageBreaks: true },
    ))
  })
})
