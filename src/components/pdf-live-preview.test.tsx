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
  WarningIcon: () => <svg data-testid="warning-small" />,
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

it('B11: reports the actual compiler cause and focuses its affected block', async () => {
  const { CompileError } = await import('@/lib/compile-errors')
  vi.useFakeTimers()
  compileMocks.buildDocumentArtifact.mockRejectedValueOnce(new CompileError('Invalid content', { kind: 'validation', diagnostics: [{ severity: 'error', message: 'Unknown math command: mystery', blockId: 'math-block' }] }))
  const select = vi.fn()
  const showEditor = vi.fn()
  const block = document.createElement('div')
  block.dataset.blockId = 'math-block'
  block.scrollIntoView = vi.fn()
  document.body.append(block)
  render(<PdfLivePreview onShowEditor={showEditor} editor={{ children: [], api: { node: () => [{ id: 'math-block' }, [2]], start: () => ({ path: [2, 0], offset: 0 }) }, tf: { select } } as never} />)
  await act(async () => { await vi.runOnlyPendingTimersAsync() })
  expect(screen.getByText('Unknown math command: mystery')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show affected block' }))
  expect(select).toHaveBeenCalledWith({ path: [2, 0], offset: 0 })
  expect(showEditor).toHaveBeenCalled()
  expect(block.scrollIntoView).toHaveBeenCalled()
  block.remove()
  vi.useRealTimers()
})

it('lists block-scoped validation and layout problems from a successful compile and focuses the block', async () => {
  vi.useFakeTimers()
  compileMocks.buildDocumentArtifact.mockResolvedValue({ source: '= Test', images: [], diagnostics: [], assetManifest: {} })
  compileMocks.compilePreparedPlateToPdf.mockResolvedValueOnce({
    pdf: new Uint8Array([37, 80, 68, 70]),
    diagnostics: [
      { code: 'equation-unconvertible', severity: 'error', phase: 'validation', blockId: 'bad-eq', message: 'Equation LaTeX could not be converted to Typst math. Unsupported commands: \\foobar.' },
      { severity: 'warning', phase: 'layout', blockId: 'wide-eq', message: 'Content in "equation" is wider than the space available on page 1; text may overlap.' },
      { code: 'academic-avoid', severity: 'info', phase: 'validation', blockId: 'note', message: 'callout blocks are outside the academic authoring profile.' },
      { severity: 'warning', message: 'A compiler warning with no block.' },
    ],
    elapsedMs: 3, initWaitMs: 0, engineWasReady: true,
  })
  const select = vi.fn()
  const block = document.createElement('div')
  block.dataset.blockId = 'wide-eq'
  block.scrollIntoView = vi.fn()
  document.body.append(block)
  render(<PdfLivePreview editor={{ children: [], api: { node: () => [{ id: 'wide-eq' }, [1]], start: () => ({ path: [1, 0], offset: 0 }) }, tf: { select } } as never} />)
  await act(async () => { await vi.runOnlyPendingTimersAsync() })
  const list = screen.getByRole('list', { name: 'Document problems' })
  expect(list.querySelectorAll('li')).toHaveLength(2)
  expect(list).toHaveTextContent('Unsupported commands: \\foobar')
  expect(list).not.toHaveTextContent('academic authoring profile')
  expect(list).not.toHaveTextContent('no block')
  fireEvent.click(screen.getAllByRole('button', { name: /Show block/ })[1]!)
  expect(select).toHaveBeenCalledWith({ path: [1, 0], offset: 0 })
  expect(block.scrollIntoView).toHaveBeenCalled()
  block.remove()
  vi.useRealTimers()
})
