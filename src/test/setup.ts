/// <reference types="node" />
import "@testing-library/jest-dom/vitest"
import { vi } from "vitest"

import { webcrypto } from "crypto"

if (typeof globalThis.DOMMatrix === "undefined") {
  class DOMMatrix2 {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0
    m11 = 1; m12 = 0; m13 = 0; m14 = 0
    m21 = 0; m22 = 1; m23 = 0; m24 = 0
    m31 = 0; m32 = 0; m33 = 1; m34 = 0
    m41 = 0; m42 = 0; m43 = 0; m44 = 1
    is2D = true
    isIdentity = true
    constructor(_transform?: string) { }
    static fromMatrix(_m: unknown) { return new DOMMatrix2() }
    static fromFloat32Array(_a: Float32Array) { return new DOMMatrix2() }
    static fromFloat64Array(_a: Float64Array) { return new DOMMatrix2() }
    invertSelf() { return this }
    multiplySelf(_m: DOMMatrix2) { return this }
    translateSelf(_x: number, _y: number, _z: number) { return this }
    scaleSelf(_x: number, _y: number) { return this }
    rotateSelf(_angle: number) { return this }
  }
  Object.defineProperty(globalThis, "DOMMatrix", { value: DOMMatrix2, configurable: true, writable: true })
}

Object.defineProperty(globalThis, "crypto", {
  value: {
    randomUUID: () => "00000000-0000-4000-8000-000000000000",
    subtle: webcrypto.subtle,
    // Real random bytes: an unfilled array gives every Yjs document client ID 0 under Bun, so two
    // editors in one test look like the same person. Only randomUUID stays fixed for stable snapshots.
    getRandomValues: <T extends ArrayBufferView | null>(arr: T): T => webcrypto.getRandomValues(arr as never) as T,
  },
})

if (typeof URL !== "undefined") {
  URL.createObjectURL = vi.fn(() => "blob:mock")
  URL.revokeObjectURL = vi.fn()
}

// jsdom has no Cache Storage API. Entries are shared across `open()` calls
// (as in real browsers, where the same named cache persists).
if (typeof globalThis.caches === "undefined") {
  const cacheEntries = new Map<string, unknown>()
  class CacheMock {
    async match(request: string | { url?: string }) {
      const key = typeof request === "string" ? request : request.url ?? String(request)
      return (cacheEntries.get(key) as Response | undefined) ?? undefined
    }
    async put(request: string | { url?: string }, response: unknown) {
      const key = typeof request === "string" ? request : request.url ?? String(request)
      cacheEntries.set(key, response)
    }
  }
  Object.defineProperty(globalThis, "caches", {
    value: {
      open: vi.fn(async () => new CacheMock()),
      delete: vi.fn(async () => {
        cacheEntries.clear()
        return true
      }),
    },
    configurable: true,
    writable: true,
  })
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
