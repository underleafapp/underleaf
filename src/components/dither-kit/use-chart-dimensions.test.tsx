import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useChartDimensions } from "./use-chart-dimensions"

// The global setup mock ignores callbacks, so stub a controllable one that
// records instances and the disconnect call.
class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  static disconnectSpy = vi.fn()

  callback: ResizeObserverCallback
  observed: Element[] = []

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    MockResizeObserver.instances.push(this)
  }

  observe(el: Element) {
    this.observed.push(el)
  }

  unobserve() {}

  disconnect() {
    MockResizeObserver.disconnectSpy()
  }
}

function defineSize(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, "clientWidth", { value: width, configurable: true })
  Object.defineProperty(el, "clientHeight", { value: height, configurable: true })
}

function Host({ onRender }: { onRender: () => void }) {
  const { ref, size } = useChartDimensions<HTMLDivElement>()
  onRender()
  return (
    <div>
      <div data-testid="host" ref={ref} />
      <output data-testid="size">{size.width}x{size.height}</output>
    </div>
  )
}

describe("useChartDimensions", () => {
  beforeEach(() => {
    MockResizeObserver.instances = []
    MockResizeObserver.disconnectSpy = vi.fn()
    vi.stubGlobal("ResizeObserver", MockResizeObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("observes the element and measures on mount", () => {
    const { getByTestId } = render(<Host onRender={vi.fn()} />)
    const host = getByTestId("host")
    const ro = MockResizeObserver.instances[0]

    expect(ro.observed).toContain(host)
    expect(getByTestId("size").textContent).toBe("0x0")

    defineSize(host, 320, 200)
    act(() => ro.callback([], ro))
    expect(getByTestId("size").textContent).toBe("320x200")
  })

  it("updates when the observed size grows", () => {
    const { getByTestId } = render(<Host onRender={vi.fn()} />)
    const host = getByTestId("host")
    const ro = MockResizeObserver.instances[0]

    defineSize(host, 100, 60)
    act(() => ro.callback([], ro))
    expect(getByTestId("size").textContent).toBe("100x60")

    defineSize(host, 240, 160)
    act(() => ro.callback([], ro))
    expect(getByTestId("size").textContent).toBe("240x160")
  })

  it("skips re-rendering when the measured size is unchanged", () => {
    const onRender = vi.fn()
    const { getByTestId } = render(<Host onRender={onRender} />)
    const host = getByTestId("host")
    const ro = MockResizeObserver.instances[0]

    defineSize(host, 320, 200)
    act(() => ro.callback([], ro))
    expect(getByTestId("size").textContent).toBe("320x200")

    const rendersAfterUpdate = onRender.mock.calls.length
    act(() => ro.callback([], ro))
    expect(onRender.mock.calls.length).toBe(rendersAfterUpdate)
  })

  it("clamps negative reported sizes to zero", () => {
    const { getByTestId } = render(<Host onRender={vi.fn()} />)
    const host = getByTestId("host")
    const ro = MockResizeObserver.instances[0]

    defineSize(host, -50, -20)
    act(() => ro.callback([], ro))
    expect(getByTestId("size").textContent).toBe("0x0")
  })

  it("disconnects the observer on unmount", () => {
    const { unmount } = render(<Host onRender={vi.fn()} />)
    expect(MockResizeObserver.instances[0]).toBeDefined()

    unmount()
    expect(MockResizeObserver.disconnectSpy).toHaveBeenCalledTimes(1)
  })
})