import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { act, render, screen, fireEvent } from "@testing-library/react"

const pdfMocks = vi.hoisted(() => ({
  onLoadSuccess: null as ((p: { numPages: number }) => void) | null,
  onLoadError: null as ((error: Error) => void) | null,
  pageHandlers: {} as Record<number, (() => void) | null>,
}))

let resizeObserverCallback: ((entries: { contentRect: { width: number } }[]) => void) | null = null

vi.mock("react-pdf", () => ({
  Document: (props: any) => {
    pdfMocks.onLoadSuccess = props.onLoadSuccess
    pdfMocks.onLoadError = props.onLoadError
    return (
      <div data-testid="pdf-document" data-file={props.file}>
        {props.children}
        {props.loading}
        {props.error}
      </div>
    )
  },
  Page: ({ pageNumber, width, devicePixelRatio, onRenderSuccess, renderTextLayer, renderAnnotationLayer }: any) => {
    pdfMocks.pageHandlers[pageNumber] = onRenderSuccess
    return <div data-testid="pdf-page" data-page={pageNumber} data-width={width ?? "undefined"} data-dpr={devicePixelRatio} data-text-layer={String(renderTextLayer)} data-annotation-layer={String(renderAnnotationLayer)} />
  },
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, animate, ...props }: any) => (
      <div data-testid="motion-div" data-blurred={animate?.filter !== "blur(0px)"} {...props}>
        {children}
      </div>
    ),
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

vi.mock("@phosphor-icons/react", () => ({
  WarningCircleIcon: () => <svg data-testid="warning-icon" />,
  ArrowCounterClockwiseIcon: () => <svg data-testid="retry-icon" />,
  SpinnerGapIcon: () => <svg data-testid="spinner" />,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, variant, size, ...props }: any) => (
    <button data-testid="pdf-button" onClick={onClick} {...props}>{children}</button>
  ),
}))

import { PdfViewer } from "./pdf-viewer"

function triggerLoadSuccess(numPages = 1) {
  act(() => {
    pdfMocks.onLoadSuccess?.({ numPages })
  })
}

function triggerLoadError(message = "PDF parsing failed") {
  act(() => {
    pdfMocks.onLoadError?.(new Error(message))
  })
}

function triggerPageRender(page = 1) {
  act(() => {
    pdfMocks.pageHandlers[page]?.()
  })
}

function triggerResize(width = 800) {
  act(() => {
    resizeObserverCallback?.([{ contentRect: { width } }])
  })
}

beforeEach(() => {
  pdfMocks.onLoadSuccess = null
  pdfMocks.onLoadError = null
  pdfMocks.pageHandlers = {}
  resizeObserverCallback = null

  vi.stubGlobal("ResizeObserver", vi.fn((cb: typeof resizeObserverCallback) => {
    resizeObserverCallback = cb
    return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
  }))

  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    cb()
    return 0
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("PdfViewer", () => {
  it("renders Document with pdfUrl as file prop", () => {
    render(<PdfViewer pdfUrl="blob:test-123" />)
    expect(screen.getByTestId("pdf-document")).toHaveAttribute("data-file", "blob:test-123")
  })

  it("starts blurred on mount", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "true")
  })

  it("stays blurred after document load until the first page renders", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(1)
    expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "true")
  })

  it("removes blur after the first page renders", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(1)
    triggerPageRender()
    expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "false")
  })

  it("renders Page component after successful load", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(1)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-page", "1")
  })

  it("enables selectable text and link annotations by default", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(1)
    const page = screen.getByTestId("pdf-page")
    expect(page).toHaveAttribute("data-text-layer", "true")
    expect(page).toHaveAttribute("data-annotation-layer", "true")
  })

  it("renders all pages for a document at the short-document threshold", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(3)
    const pages = screen.getAllByTestId("pdf-page")
    expect(pages).toHaveLength(3)
    pages.forEach((page, i) => {
      expect(page).toHaveAttribute("data-page", String(i + 1))
    })
  })

  it("virtualizes documents above three pages with a one-page buffer", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(10)
    expect(screen.getAllByTestId("pdf-page").map((page) => page.dataset.page)).toEqual(["1", "2"])
  })

  it("caps page rendering DPR in both short and windowed documents", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 3 })
    const { rerender } = render(<PdfViewer pdfUrl="blob:short" />)
    triggerResize()
    triggerLoadSuccess(3)
    expect(screen.getAllByTestId("pdf-page").every((page) => page.dataset.dpr === "1.5")).toBe(true)

    rerender(<PdfViewer pdfUrl="blob:long" />)
    triggerLoadSuccess(10)
    expect(screen.getAllByTestId("pdf-page").every((page) => page.dataset.dpr === "1.5")).toBe(true)
  })

  it("renders no pages when numPages is 0", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(0)
    expect(screen.queryByTestId("pdf-page")).not.toBeInTheDocument()
  })

  it("shows error state with retry button on load error", () => {
    render(<PdfViewer pdfUrl="blob:test-error" />)
    triggerLoadError()
    expect(screen.getByText("Failed to load PDF preview")).toBeInTheDocument()
    expect(screen.getByText("Retry")).toBeInTheDocument()
  })

  it("calls onLoadError prop when document fails to load", () => {
    const onLoadError = vi.fn()
    render(<PdfViewer pdfUrl="blob:test" onLoadError={onLoadError} />)
    triggerLoadError()
    expect(onLoadError).toHaveBeenCalledOnce()
  })

  it("no error state when load succeeds", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerResize()
    triggerLoadSuccess(1)
    expect(screen.queryByText("Failed to load PDF preview")).not.toBeInTheDocument()
    expect(screen.getByTestId("pdf-page")).toBeInTheDocument()
  })

  it("retry button resets error state and attempts reload", () => {
    render(<PdfViewer pdfUrl="blob:test" />)
    triggerLoadError()
    expect(screen.getByText("Retry")).toBeInTheDocument()
    fireEvent.click(screen.getByText("Retry"))
    expect(screen.getByTestId("pdf-document")).toBeInTheDocument()
    expect(screen.queryByText("Failed to load PDF preview")).not.toBeInTheDocument()
  })

  it("passes scale to Page width via containerWidth", () => {
    render(<PdfViewer pdfUrl="blob:test" scale={0.5} />)
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 800 } }])
    })
    triggerLoadSuccess(1)
    const page = screen.getByTestId("pdf-page")
    expect(page).toHaveAttribute("data-width", String((800 - 32) * 0.5))
  })

  it("page width accounts for 32px padding", () => {
    render(<PdfViewer pdfUrl="blob:test" scale={1} />)
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 1000 } }])
    })
    triggerLoadSuccess(1)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", "968")
  })

  it("does not render pages until the container width is measured", () => {
    render(<PdfViewer pdfUrl="blob:test" scale={0.5} />)
    triggerLoadSuccess(1)
    // Without a measured width the pages must stay unrendered — react-pdf
    // would otherwise paint them at the PDF's intrinsic point size, which is
    // wider than the panel and looks like the preview "growing randomly".
    expect(screen.queryByTestId("pdf-page")).not.toBeInTheDocument()

    triggerResize(800)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", String((800 - 32) * 0.5))
  })

  describe("recovery", () => {
    it("recovers from load error when given a new pdfUrl", () => {
      const { rerender } = render(<PdfViewer pdfUrl="blob:first" />)
      triggerLoadError()
      expect(screen.getByText("Failed to load PDF preview")).toBeInTheDocument()
      rerender(<PdfViewer pdfUrl="blob:second" />)
      expect(screen.getByTestId("pdf-document")).toHaveAttribute("data-file", "blob:second")
    })

    it("loads pages after error recovery with new pdfUrl", () => {
      const { rerender } = render(<PdfViewer pdfUrl="blob:first" />)
      triggerResize()
      triggerLoadError()
      rerender(<PdfViewer pdfUrl="blob:second" />)
      triggerLoadSuccess(2)
      expect(screen.queryByText("Failed to load PDF preview")).not.toBeInTheDocument()
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(2)
    })

    it("handles rapid load success calls gracefully", () => {
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerResize()
      triggerLoadSuccess(3)
      triggerLoadSuccess(3)
      triggerLoadSuccess(3)
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(3)
    })
  })

  describe("loading timeout", () => {
    it("shows error state after 30s timeout", () => {
      vi.useFakeTimers()
      render(<PdfViewer pdfUrl="blob:test" />)
      expect(screen.getByTestId("pdf-document")).toBeInTheDocument()

      act(() => { vi.advanceTimersByTime(30000) })

      expect(screen.getByText("Failed to load PDF preview")).toBeInTheDocument()
      vi.useRealTimers()
    })

    it("calls onLoadError when loading times out", () => {
      vi.useFakeTimers()
      const onLoadError = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onLoadError={onLoadError} />)

      act(() => { vi.advanceTimersByTime(30000) })

      expect(onLoadError).toHaveBeenCalledOnce()
      vi.useRealTimers()
    })

    it("does not timeout after successful load", () => {
      vi.useFakeTimers()
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerResize()
      triggerLoadSuccess(2)

      act(() => { vi.advanceTimersByTime(15000) })

      expect(screen.queryByText("Failed to load PDF preview")).not.toBeInTheDocument()
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(2)
      vi.useRealTimers()
    })

    it("does not timeout after load error", () => {
      vi.useFakeTimers()
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerLoadError()

      act(() => { vi.advanceTimersByTime(15000) })

      expect(screen.getByText("Failed to load PDF preview")).toBeInTheDocument()
      vi.useRealTimers()
    })
  })

  describe("loading", () => {
    it("does not render skeleton rows while the PDF is loading", () => {
      const { container } = render(<PdfViewer pdfUrl="blob:test" />)
      expect(container.querySelectorAll('[class*="animate-pulse"]')).toHaveLength(0)
    })

    it("shows a spinner while the PDF is loading", () => {
      render(<PdfViewer pdfUrl="blob:test" />)
      expect(screen.getByTestId("spinner")).toBeInTheDocument()
      expect(screen.getByRole("status")).toBeInTheDocument()
    })

    it("keeps the spinner after the document loads until the first page renders", () => {
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerLoadSuccess(1)
      expect(screen.getByTestId("spinner")).toBeInTheDocument()
    })

    it("hides the spinner after the first page renders", () => {
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerResize()
      triggerLoadSuccess(1)
      triggerPageRender()
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument()
    })

    it("hides the spinner when loading fails", () => {
      render(<PdfViewer pdfUrl="blob:test" />)
      triggerLoadError()
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument()
    })
  })

  describe("onDocumentReady", () => {
    it("calls onDocumentReady when the first page renders", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerResize()
      triggerLoadSuccess(1)
      triggerPageRender()
      expect(onDocumentReady).toHaveBeenCalledOnce()
      expect(onDocumentReady).toHaveBeenCalledWith("blob:test")
    })

    it("calls onDocumentReady when any page renders, not only page 1", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerResize()
      triggerLoadSuccess(10)
      triggerPageRender(2)
      expect(onDocumentReady).toHaveBeenCalledOnce()
      expect(onDocumentReady).toHaveBeenCalledWith("blob:test")
    })

    it("does not call onDocumentReady before the first page renders", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerLoadSuccess(1)
      expect(onDocumentReady).not.toHaveBeenCalled()
    })

    it("does not call onDocumentReady when loading fails", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerLoadError()
      expect(onDocumentReady).not.toHaveBeenCalled()
    })

    it("calls onDocumentReady only once on repeated page renders", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerResize()
      triggerLoadSuccess(1)
      triggerPageRender()
      triggerPageRender()
      triggerPageRender()
      expect(onDocumentReady).toHaveBeenCalledOnce()
    })

    it("does not fall back to ready after a load error", () => {
      vi.useFakeTimers()
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerLoadError()

      act(() => { vi.advanceTimersByTime(5000) })

      expect(onDocumentReady).not.toHaveBeenCalled()
      expect(screen.getByText("Failed to load PDF preview")).toBeInTheDocument()
      vi.useRealTimers()
    })

    it("reports ready after a retry succeeds", () => {
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerResize()
      triggerLoadError()
      fireEvent.click(screen.getByText("Retry"))

      triggerLoadSuccess(1)
      triggerPageRender(1)
      expect(onDocumentReady).toHaveBeenCalledOnce()
      expect(onDocumentReady).toHaveBeenCalledWith("blob:test")
    })

    it("falls back to ready after the first-page render timeout", () => {
      vi.useFakeTimers()
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerLoadSuccess(1)
      expect(onDocumentReady).not.toHaveBeenCalled()

      act(() => { vi.advanceTimersByTime(5000) })

      expect(onDocumentReady).toHaveBeenCalledOnce()
      expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "false")
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument()
      vi.useRealTimers()
    })

    it("does not fall back to ready before the first-page render timeout", () => {
      vi.useFakeTimers()
      const onDocumentReady = vi.fn()
      render(<PdfViewer pdfUrl="blob:test" onDocumentReady={onDocumentReady} />)
      triggerLoadSuccess(1)

      act(() => { vi.advanceTimersByTime(4999) })

      expect(onDocumentReady).not.toHaveBeenCalled()
      expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "true")
      vi.useRealTimers()
    })
  })

  describe("pinch-to-resize", () => {
    it("calls onScaleChange on ctrl+wheel when pinch enabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange).toHaveBeenCalledOnce()
      expect(onScaleChange.mock.calls[0][0]).toBeGreaterThan(1)
    })

    it("does not call onScaleChange on wheel without ctrlKey when pinch enabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100 })
      expect(onScaleChange).not.toHaveBeenCalled()
    })

    it("does not call onScaleChange on ctrl+wheel when pinch disabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize={false} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange).not.toHaveBeenCalled()
    })

    it("zooms in on ctrl+wheel down (negative deltaY)", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange.mock.calls[0][0]).toBeGreaterThan(1)
    })

    it("zooms out on ctrl+wheel up (positive deltaY)", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={2} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: 100, ctrlKey: true })
      expect(onScaleChange.mock.calls[0][0]).toBeLessThan(2)
    })

    it("clamps zoom to minimum of 0.25", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={0.25} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: 100, ctrlKey: true })
      const calls = onScaleChange.mock.calls
      expect(calls[calls.length - 1][0]).toBeGreaterThanOrEqual(0.25)
    })

    it("clamps zoom to maximum of 5", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={5} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      const calls = onScaleChange.mock.calls
      expect(calls[calls.length - 1][0]).toBeLessThanOrEqual(5)
    })

    it("supports metaKey as alternative to ctrlKey", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, metaKey: true })
      expect(onScaleChange).toHaveBeenCalled()
    })

    it("touch pinch stores initial distance for two-finger touch", () => {
      const { container } = render(
        <PdfViewer pdfUrl="blob:test" enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.touchStart(scrollContainer, {
        touches: [
          { clientX: 0, clientY: 0 },
          { clientX: 100, clientY: 0 },
        ],
      })
      const touchMoveEvent = new TouchEvent("touchmove", {
        touches: [
          { clientX: 0, clientY: 0 } as any,
          { clientX: 200, clientY: 0 } as any,
        ],
      })
      Object.defineProperty(touchMoveEvent, "touches", {
        value: [
          { clientX: 0, clientY: 0 },
          { clientX: 200, clientY: 0 },
        ],
      })
      scrollContainer.dispatchEvent(touchMoveEvent)
    })
  })

  describe("zoom bridge", () => {
    it("paints pending zoom through the state-driven transform bridge", () => {
      const { rerender } = render(<PdfViewer pdfUrl="blob:test" scale={1} />)
      triggerResize(800)
      triggerLoadSuccess(1)
      rerender(<PdfViewer pdfUrl="blob:test" scale={1.25} />)
      expect(screen.getByTestId("motion-div").style.transform).toBe("scale(1.25)")
      // Canvas stays laid out at the committed scale until the commit lands.
      expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", "768")
    })

    it("commits canvas width and resets the bridge after the debounce", () => {
      vi.useFakeTimers()
      const { rerender } = render(<PdfViewer pdfUrl="blob:test" scale={1} />)
      triggerResize(800)
      triggerLoadSuccess(1)
      rerender(<PdfViewer pdfUrl="blob:test" scale={1.25} />)
      act(() => { vi.advanceTimersByTime(600) })
      expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", String((800 - 32) * 1.25))
      expect(screen.getByTestId("motion-div").style.transform).toBe("scale(1)")
      vi.useRealTimers()
    })

    it("never leaves a stale magnifier transform when scale stops changing", () => {
      const { rerender } = render(<PdfViewer pdfUrl="blob:test" scale={5} />)
      triggerResize(800)
      // A clamped wheel tick re-reports the same scale; with no imperative
      // DOM writes there is no stranded ≠1 transform.
      rerender(<PdfViewer pdfUrl="blob:test" scale={5} />)
      expect(screen.getByTestId("motion-div").style.transform).toBe("scale(1)")
    })
  })
})
