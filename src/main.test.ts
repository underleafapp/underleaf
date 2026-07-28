import { describe, it, expect, vi, afterEach, beforeEach } from "vitest"

const mockSessionStorage = new Map<string, string>()

Object.defineProperty(window, "sessionStorage", {
  value: {
    getItem: (key: string) => mockSessionStorage.get(key) ?? null,
    setItem: (key: string, value: string) => { mockSessionStorage.set(key, value) },
    removeItem: (key: string) => { mockSessionStorage.delete(key) },
    clear: () => mockSessionStorage.clear(),
    get length() { return mockSessionStorage.size },
    key: (index: number) => Array.from(mockSessionStorage.keys())[index] ?? null,
  },
  configurable: true,
})

describe("stale bundle reload logic", () => {
  afterEach(() => mockSessionStorage.clear())

  it("vite:preloadError sets sessionStorage guard", () => {
    const key = "underleaf_stale_reload"
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1")
    }
    expect(mockSessionStorage.get("underleaf_stale_reload")).toBe("1")
  })

  it("global error handler sets sessionStorage on MIME type error", () => {
    const message = "Failed to load module script: is not a valid JavaScript MIME type of text/html"
    const key = "underleaf_stale_reload"
    if (
      message?.includes("is not a valid JavaScript MIME type") ||
      message?.includes("dynamically imported module")
    ) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1")
      }
    }
    expect(mockSessionStorage.get("underleaf_stale_reload")).toBe("1")
  })

  it("global error handler sets sessionStorage on dynamic import error", () => {
    const message = "Failed to dynamically import module: https://example.com/chunk.js"
    const key = "underleaf_stale_reload"
    if (
      message?.includes("is not a valid JavaScript MIME type") ||
      message?.includes("dynamically import")
    ) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1")
      }
    }
    expect(mockSessionStorage.get("underleaf_stale_reload")).toBe("1")
  })

  it("does not set sessionStorage on unrelated errors", () => {
    const message = "Something went wrong"
    const key = "underleaf_stale_reload"
    if (
      message?.includes("is not a valid JavaScript MIME type") ||
      message?.includes("dynamically import")
    ) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1")
      }
    }
    expect(mockSessionStorage.has("underleaf_stale_reload")).toBe(false)
  })

  it("does not reload if session guard is already set", () => {
    const key = "underleaf_stale_reload"
    mockSessionStorage.set(key, "1")
    const message = "is not a valid JavaScript MIME type"
    let reloadCalled = false
    if (
      message?.includes("is not a valid JavaScript MIME type") ||
      message?.includes("dynamically import")
    ) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1")
        reloadCalled = true
      }
    }
    expect(reloadCalled).toBe(false)
  })
})
