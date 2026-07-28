import "@testing-library/jest-dom/vitest"
import { vi } from "vitest"

import { webcrypto } from "crypto"

Object.defineProperty(globalThis, "crypto", {
  value: {
    randomUUID: () => "00000000-0000-4000-8000-000000000000",
    subtle: webcrypto.subtle,
    getRandomValues: (arr: Uint8Array) => arr,
  },
})

if (typeof URL !== "undefined" && URL.createObjectURL) {
  URL.createObjectURL = vi.fn(() => "blob:mock")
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
  if (!("clipboard" in navigator)) {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    })
  }
}
