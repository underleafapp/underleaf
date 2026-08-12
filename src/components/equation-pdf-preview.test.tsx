import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
  Document: ({ children }: { children?: React.ReactNode }) => <div data-testid="pdf-document">{children}</div>,
  Page: () => <div data-testid="pdf-page" />,
}))

import { EquationPdfPreview } from "./equation-pdf-preview"

const createObjectURL = vi.fn(() => "blob:pdf")
const revokeObjectURL = vi.fn()

beforeEach(() => {
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL })
  vi.mocked(createObjectURL).mockClear()
  vi.mocked(revokeObjectURL).mockClear()
})

describe("EquationPdfPreview", () => {
  it("shows a compiling message while no PDF is available", () => {
    render(<EquationPdfPreview pdfBytes={null} />)
    expect(screen.getByText(/compiling preview/i)).toBeInTheDocument()
  })

  it("renders the PDF document once bytes arrive", () => {
    render(<EquationPdfPreview pdfBytes={new Uint8Array([37, 80, 68, 70])} />)
    expect(screen.getByTestId("pdf-document")).toBeInTheDocument()
    expect(screen.getByTestId("pdf-page")).toBeInTheDocument()
    expect(createObjectURL).toHaveBeenCalled()
  })

  it("revokes the previous object URL when new bytes replace old ones", () => {
    const { rerender } = render(<EquationPdfPreview pdfBytes={new Uint8Array([1])} />)
    rerender(<EquationPdfPreview pdfBytes={new Uint8Array([2])} />)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:pdf")
  })

  it("shows the compiling message again when the PDF is cleared", () => {
    const { rerender } = render(<EquationPdfPreview pdfBytes={new Uint8Array([1])} />)
    rerender(<EquationPdfPreview pdfBytes={null} />)
    expect(screen.getByText(/compiling preview/i)).toBeInTheDocument()
  })

  it("revokes the object URL on unmount", () => {
    const { unmount } = render(<EquationPdfPreview pdfBytes={new Uint8Array([1])} />)
    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:pdf")
  })
})