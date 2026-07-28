import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("react-pdf", () => ({
  Document: ({ children }: any) => <div data-testid="pdf-document">{children}</div>,
  Page: () => <div data-testid="pdf-page" />,
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("@phosphor-icons/react", () => ({ WarningCircleIcon: () => null }))

import { PdfFallbackViewer } from "./pdf-fallback-viewer"

describe("PdfFallbackViewer", () => {
  it("renders without crashing with a PDF URL", () => {
    const { container } = render(<PdfFallbackViewer pdfUrl="https://example.com/test.pdf" />)
    expect(container.querySelector('[style*="transform"]')).toBeTruthy()
  })
})
