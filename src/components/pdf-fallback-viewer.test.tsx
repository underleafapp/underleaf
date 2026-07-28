import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { PdfFallbackViewer } from "./pdf-fallback-viewer"

describe("PdfFallbackViewer", () => {
  it("renders loading state with a PDF URL", () => {
    render(<PdfFallbackViewer pdfUrl="https://example.com/test.pdf" />)
    expect(screen.getByText(/loading|document/i)).toBeDefined()
  })
})
