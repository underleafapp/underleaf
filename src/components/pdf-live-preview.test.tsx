import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"

const compileMocks = vi.hoisted(() => ({
  buildDocumentArtifact: vi.fn(),
  compilePreparedPlateToPdf: vi.fn(),
}))

const documentState = { title: "Test", publishing: {}, variables: [] as never[], globalRevision: 0 }
const uploadState = { uploads: [] as never[] }

vi.mock("@/editor/export/typst/compile", () => compileMocks)
vi.mock("@/components/pdf-viewer", () => ({
  PdfViewer: ({ pdfUrl, onDocumentReady }: { pdfUrl: string; onDocumentReady?: (url: string) => void }) => (
    <button data-testid="pdf-viewer" onClick={() => onDocumentReady?.(pdfUrl)}>{pdfUrl}</button>
  ),
}))
vi.mock("@/editor/document/store", () => ({
  useDocumentStore: (selector: (state: typeof documentState) => unknown) => selector(documentState),
}))
vi.mock("@/lib/upload-store", () => ({
  hasUploadingImages: () => false,
  useUploadStore: (selector: (state: typeof uploadState) => unknown) => selector(uploadState),
}))
vi.mock("@phosphor-icons/react", () => ({
  SpinnerGapIcon: () => <svg data-testid="spinner" />,
  WarningCircleIcon: () => <svg data-testid="warning" />,
}))

import { PdfLivePreview } from "./pdf-live-preview"

describe("PdfLivePreview performance telemetry", () => {
  beforeEach(() => {
    compileMocks.buildDocumentArtifact.mockResolvedValue({ source: "= Test", images: [], diagnostics: [], assetManifest: {} })
    compileMocks.compilePreparedPlateToPdf.mockResolvedValue({
      pdf: new Uint8Array([37, 80, 68, 70]),
      diagnostics: [],
      elapsedMs: 3,
      initWaitMs: 0,
      engineWasReady: true,
    })
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0)
      return 0
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("records the end-to-end span through the first PDF page paint", async () => {
    vi.useFakeTimers()
    const mark = vi.spyOn(performance, "mark")
    const measure = vi.spyOn(performance, "measure")

    render(<PdfLivePreview editor={{ children: [{ type: "p", children: [{ text: "Test" }] }] } as never} />)
    await act(async () => { await vi.runOnlyPendingTimersAsync() })

    expect(compileMocks.buildDocumentArtifact).toHaveBeenCalledOnce()
    expect(compileMocks.compilePreparedPlateToPdf).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByTestId("pdf-viewer"))
    await act(async () => { await vi.runOnlyPendingTimersAsync() })

    expect(mark).toHaveBeenCalled()
    expect(measure).toHaveBeenCalledWith("underleaf.preview-debounce", expect.any(String), expect.any(String))
    expect(measure).toHaveBeenCalledWith("underleaf.preview-artifact", expect.any(String), expect.any(String))
    expect(measure).toHaveBeenCalledWith("underleaf.preview-compile", expect.any(String), expect.any(String))
    expect(measure).toHaveBeenCalledWith("underleaf.preview-pdf-load", expect.any(String), expect.any(String))
    expect(measure).toHaveBeenCalledWith("underleaf.preview-total", expect.any(String), expect.any(String))
    vi.useRealTimers()
  })
})
