import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { act, render, screen, fireEvent } from "@testing-library/react"

const pdfMocks = vi.hoisted(() => ({
  onLoadSuccess: null as ((p: { numPages: number }) => void) | null,
  onLoadError: null as (() => void) | null,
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
  Page: ({ pageNumber, width }: any) => (
    <div data-testid="pdf-page" data-page={pageNumber} data-width={width ?? "undefined"} />
  ),
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, animate, initial, exit, transition, ...props }: any) => (
      <div data-testid="motion-div" data-blurred={animate?.filter !== "blur(0px)"} {...props}>
        {children}
      </div>
    ),
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

vi.mock("@phosphor-icons/react", () => ({
  WarningCircleIcon: () => <svg data-testid="warning-icon" />,
}))

import { PdfFallbackViewer } from "./pdf-fallback-viewer"

function triggerLoadSuccess(numPages = 1) {
  act(() => {
    pdfMocks.onLoadSuccess?.({ numPages })
  })
}

function triggerLoadError() {
  act(() => {
    pdfMocks.onLoadError?.()
  })
}

beforeEach(() => {
  pdfMocks.onLoadSuccess = null
  pdfMocks.onLoadError = null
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

describe("PdfFallbackViewer", () => {
  it("renders Document with pdfUrl as file prop", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test-123" />)
    expect(screen.getByTestId("pdf-document")).toHaveAttribute("data-file", "blob:test-123")
  })

  it("starts blurred on mount", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "true")
  })

  it("removes blur after successful load", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(1)
    expect(screen.getByTestId("motion-div")).toHaveAttribute("data-blurred", "false")
  })

  it("renders Page component after successful load", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(1)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-page", "1")
  })

  it("renders all pages for multi-page PDF", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(5)
    const pages = screen.getAllByTestId("pdf-page")
    expect(pages).toHaveLength(5)
    pages.forEach((page, i) => {
      expect(page).toHaveAttribute("data-page", String(i + 1))
    })
  })

  it("renders no pages when numPages is 0", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(0)
    expect(screen.queryByTestId("pdf-page")).not.toBeInTheDocument()
  })

  it("shows iframe fallback on load error", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test-error" />)
    triggerLoadError()
    const iframe = document.querySelector("iframe")
    expect(iframe).toBeInTheDocument()
    expect(iframe).toHaveAttribute("src", "blob:test-error#toolbar=0")
    expect(iframe).toHaveAttribute("title", "PDF Preview")
  })

  it("calls onError prop when document fails to load", () => {
    const onError = vi.fn()
    render(<PdfFallbackViewer pdfUrl="blob:test" onError={onError} />)
    triggerLoadError()
    expect(onError).toHaveBeenCalledOnce()
  })

  it("removes motion div and renders iframe after load error", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    expect(screen.getByTestId("motion-div")).toBeInTheDocument()
    triggerLoadError()
    expect(screen.queryByTestId("motion-div")).not.toBeInTheDocument()
    expect(document.querySelector("iframe")).toBeInTheDocument()
  })

  it("no iframe render when load succeeds", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" />)
    triggerLoadSuccess(1)
    expect(document.querySelector("iframe")).not.toBeInTheDocument()
    expect(screen.getByTestId("pdf-page")).toBeInTheDocument()
  })

  it("passes scale to Page width via containerWidth", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" scale={0.5} />)
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 800 } }])
    })
    triggerLoadSuccess(1)
    const page = screen.getByTestId("pdf-page")
    expect(page).toHaveAttribute("data-width", String((800 - 32) * 0.5))
  })

  it("page width accounts for 32px padding", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" scale={1} />)
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 1000 } }])
    })
    triggerLoadSuccess(1)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", "968")
  })

  it("page width is undefined when containerWidth is not set", () => {
    render(<PdfFallbackViewer pdfUrl="blob:test" scale={0.5} />)
    triggerLoadSuccess(1)
    expect(screen.getByTestId("pdf-page")).toHaveAttribute("data-width", "undefined")
  })

  describe("recovery", () => {
    it("recovers from load error when given a new pdfUrl", () => {
      const { rerender } = render(<PdfFallbackViewer pdfUrl="blob:first" />)
      triggerLoadError()
      expect(document.querySelector("iframe")).toBeInTheDocument()
      rerender(<PdfFallbackViewer pdfUrl="blob:second" />)
      expect(screen.getByTestId("pdf-document")).toHaveAttribute("data-file", "blob:second")
    })

    it("loads pages after error recovery with new pdfUrl", () => {
      const { rerender } = render(<PdfFallbackViewer pdfUrl="blob:first" />)
      triggerLoadError()
      rerender(<PdfFallbackViewer pdfUrl="blob:second" />)
      triggerLoadSuccess(2)
      expect(document.querySelector("iframe")).not.toBeInTheDocument()
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(2)
    })

    it("handles rapid load success calls gracefully", () => {
      render(<PdfFallbackViewer pdfUrl="blob:test" />)
      triggerLoadSuccess(3)
      triggerLoadSuccess(3)
      triggerLoadSuccess(3)
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(3)
    })
  })

  describe("loading timeout", () => {
    it("switches to iframe fallback after 15s timeout", () => {
      vi.useFakeTimers()
      render(<PdfFallbackViewer pdfUrl="blob:test" />)
      expect(screen.getByTestId("pdf-document")).toBeInTheDocument()

      act(() => { vi.advanceTimersByTime(15000) })

      expect(document.querySelector("iframe")).toBeInTheDocument()
      expect(document.querySelector("iframe")).toHaveAttribute("src", "blob:test#toolbar=0")
      vi.useRealTimers()
    })

    it("calls onError when loading times out", () => {
      vi.useFakeTimers()
      const onError = vi.fn()
      render(<PdfFallbackViewer pdfUrl="blob:test" onError={onError} />)

      act(() => { vi.advanceTimersByTime(15000) })

      expect(onError).toHaveBeenCalledOnce()
      vi.useRealTimers()
    })

    it("does not timeout after successful load", () => {
      vi.useFakeTimers()
      render(<PdfFallbackViewer pdfUrl="blob:test" />)
      triggerLoadSuccess(2)

      act(() => { vi.advanceTimersByTime(15000) })

      expect(document.querySelector("iframe")).not.toBeInTheDocument()
      expect(screen.getAllByTestId("pdf-page")).toHaveLength(2)
      vi.useRealTimers()
    })

    it("does not timeout after load error", () => {
      vi.useFakeTimers()
      render(<PdfFallbackViewer pdfUrl="blob:test" />)
      triggerLoadError()

      act(() => { vi.advanceTimersByTime(15000) })

      expect(document.querySelector("iframe")).toBeInTheDocument()
      expect(screen.queryByTestId("motion-div")).not.toBeInTheDocument()
      vi.useRealTimers()
    })
  })

  describe("loading skeleton", () => {
    it("always shows 3 skeleton rows while PDF is loading", () => {
      const { container } = render(<PdfFallbackViewer pdfUrl="blob:test" />)
      const skeletons = container.querySelectorAll('[class*="animate-pulse"]')
      expect(skeletons).toHaveLength(3)
    })
  })

  describe("pinch-to-resize", () => {
    it("calls onScaleChange on ctrl+wheel when pinch enabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange).toHaveBeenCalledOnce()
      expect(onScaleChange.mock.calls[0][0]).toBeGreaterThan(1)
    })

    it("does not call onScaleChange on wheel without ctrlKey when pinch enabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100 })
      expect(onScaleChange).not.toHaveBeenCalled()
    })

    it("does not call onScaleChange on ctrl+wheel when pinch disabled", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange).not.toHaveBeenCalled()
    })

    it("zooms in on ctrl+wheel down (negative deltaY)", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      expect(onScaleChange.mock.calls[0][0]).toBeGreaterThan(1)
    })

    it("zooms out on ctrl+wheel up (positive deltaY)", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={2} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: 100, ctrlKey: true })
      expect(onScaleChange.mock.calls[0][0]).toBeLessThan(2)
    })

    it("clamps zoom to minimum of 0.25", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={0.25} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: 100, ctrlKey: true })
      const calls = onScaleChange.mock.calls
      expect(calls[calls.length - 1][0]).toBeGreaterThanOrEqual(0.25)
    })

    it("clamps zoom to maximum of 5", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize scale={5} />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, ctrlKey: true })
      const calls = onScaleChange.mock.calls
      expect(calls[calls.length - 1][0]).toBeLessThanOrEqual(5)
    })

    it("supports metaKey as alternative to ctrlKey", () => {
      const onScaleChange = vi.fn()
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" onScaleChange={onScaleChange} enablePinchToResize />,
      )
      const scrollContainer = container.querySelector('[class*="overflow-y-scroll"]')!
      fireEvent.wheel(scrollContainer, { deltaY: -100, metaKey: true })
      expect(onScaleChange).toHaveBeenCalled()
    })

    it("touch pinch stores initial distance for two-finger touch", () => {
      const { container } = render(
        <PdfFallbackViewer pdfUrl="blob:test" enablePinchToResize />,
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
})
