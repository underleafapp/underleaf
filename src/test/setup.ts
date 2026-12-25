/// <reference types="node" />
import "@testing-library/jest-dom/vitest"
import { vi } from "vitest"

import { webcrypto } from "crypto"

Object.defineProperty(globalThis, "crypto", {
  value: {
    randomUUID: () => "00000000-0000-4000-8000-000000000000",
    subtle: webcrypto.subtle,
    // Real random bytes; only randomUUID stays fixed for stable snapshots.
    getRandomValues: <T extends ArrayBufferView | null>(arr: T): T => webcrypto.getRandomValues(arr as never) as T,
  },
})

if (typeof URL !== "undefined") {
  URL.createObjectURL = vi.fn(() => "blob:mock")
  URL.revokeObjectURL = vi.fn()
}

const store: Record<string, string> = {}
const localStorageMock: Storage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => { store[key] = value },
  removeItem: (key: string) => { delete store[key] },
  clear: () => { for (const key in store) delete store[key] },
  get length() { return Object.keys(store).length },
  key: (index: number) => Object.keys(store)[index] ?? null,
}
Object.defineProperty(globalThis, "localStorage", { value: localStorageMock })

if (typeof window !== "undefined") {
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventMock extends MouseEvent {
      pointerId = 1
      pointerType = "mouse"
      constructor(type: string, params: PointerEventInit = {}) {
        super(type, params)
        if (params.pointerId !== undefined) this.pointerId = params.pointerId
        if (params.pointerType !== undefined) this.pointerType = params.pointerType
      }
    }
    Object.defineProperty(window, "PointerEvent", {
      value: PointerEventMock,
      configurable: true,
      writable: true,
    })
    Object.defineProperty(globalThis, "PointerEvent", {
      value: PointerEventMock,
      configurable: true,
      writable: true,
    })
  }

  Object.defineProperty(window, "matchMedia", {
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })

  class ResizeObserverMock {
    constructor(_callback?: ResizeObserverCallback) {}
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, "ResizeObserver", { value: ResizeObserverMock, writable: true, configurable: true })

  class IntersectionObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, "IntersectionObserver", { value: IntersectionObserverMock, writable: true, configurable: true })

  // Clipboard mock for user-event compatibility
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
    writable: true,
  })

  // Keep telemetry from consuming request mocks used by individual tests.
  if (!("sendBeacon" in navigator)) {
    Object.defineProperty(navigator, "sendBeacon", {
      value: vi.fn(() => true),
      configurable: true,
    })
  }

  // base-ui's ScrollArea calls viewport.getAnimations() on a delay; jsdom
  // has no Web Animations API. Return an empty list so scroll areas don't
  // throw in tests.
  if (typeof Element.prototype.getAnimations === "undefined") {
    Object.defineProperty(Element.prototype, "getAnimations", {
      value: () => [],
      configurable: true,
    })
  }

  if (typeof Element.prototype.setPointerCapture === "undefined") {
    Object.defineProperty(Element.prototype, "setPointerCapture", {
      value: () => {},
      configurable: true,
      writable: true,
    })
    Object.defineProperty(Element.prototype, "releasePointerCapture", {
      value: () => {},
      configurable: true,
      writable: true,
    })
  }

  // base-ui's Popover waits for exit animations before unmounting; jsdom has
  // no animation timing, so components close synchronously instead.
  if (typeof (globalThis as any).BASE_UI_ANIMATIONS_DISABLED === "undefined") {
    Object.defineProperty(globalThis, "BASE_UI_ANIMATIONS_DISABLED", {
      value: true,
      configurable: true,
    })
  }

  // jsdom does not implement scrollIntoView.
  if (typeof Element.prototype.scrollIntoView === "undefined") {
    Element.prototype.scrollIntoView = vi.fn()
  }

  if (typeof document !== "undefined" && typeof document.elementFromPoint === "undefined") {
    document.elementFromPoint = () => null
    document.elementsFromPoint = () => []
  }

  if (typeof Range !== "undefined") {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({})
    })
  }
  if (typeof Element !== "undefined") {
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList
    Element.prototype.getBoundingClientRect = () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({})
    })
  }
}
