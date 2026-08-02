import { describe, it, expect, vi, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { ImportDialog, type ImportFileType } from "./import-dialog"

const baseProps = {
  open: true,
  fileName: "thesis.docx",
  fileType: "docx" as ImportFileType,
  summary: "3 sections and 12 blocks detected",
  onNewDraft: vi.fn(),
  onAppend: vi.fn(),
  onCancel: vi.fn(),
}

afterEach(cleanup)

describe("ImportDialog", () => {
  it("renders the file name and summary", () => {
    render(<ImportDialog {...baseProps} />)
    expect(screen.getByText("Import thesis.docx")).toBeDefined()
    expect(screen.getByText("3 sections and 12 blocks detected")).toBeDefined()
  })

  it("shows the document icon for pdf and docx imports", () => {
    render(<ImportDialog {...baseProps} />)
    expect(document.querySelectorAll("svg").length).toBeGreaterThan(0)
  })

  it("calls onNewDraft when New draft is clicked", () => {
    render(<ImportDialog {...baseProps} />)
    fireEvent.click(screen.getByRole("button", { name: "New draft" }))
    expect(baseProps.onNewDraft).toHaveBeenCalledTimes(1)
  })

  it("calls onAppend when Append to current is clicked", () => {
    render(<ImportDialog {...baseProps} />)
    fireEvent.click(screen.getByRole("button", { name: "Append to current" }))
    expect(baseProps.onAppend).toHaveBeenCalledTimes(1)
  })

  it("calls onCancel when Cancel is clicked", () => {
    render(<ImportDialog {...baseProps} />)
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(baseProps.onCancel).toHaveBeenCalledTimes(1)
  })

  it("calls onCancel when the dialog is dismissed", () => {
    const onOpenChange = vi.fn()
    render(<ImportDialog {...baseProps} onCancel={onOpenChange} />)
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(onOpenChange).toHaveBeenCalled()
  })

  it("renders nothing interactive when closed", () => {
    render(<ImportDialog {...baseProps} open={false} />)
    expect(screen.queryByRole("button", { name: "New draft" })).toBeNull()
  })
})
