import { describe, it, expect, afterEach } from "vitest"
import { getApiUrl } from "./api-url"

describe("getApiUrl", () => {
  const win = window as unknown as Record<string, unknown>
  const originalTauri = win.__TAURI_INTERNALS__

  afterEach(() => {
    if (originalTauri === undefined) {
      delete win.__TAURI_INTERNALS__
    } else {
      win.__TAURI_INTERNALS__ = originalTauri
    }
  })

  it("returns absolute path on website (non-Tauri)", () => {
    delete win.__TAURI_INTERNALS__
    const origin = window.location.origin
    expect(getApiUrl("/api/agent")).toBe(`${origin}/api/agent`)
    expect(getApiUrl("/api/sessions")).toBe(`${origin}/api/sessions`)
  })

  it("returns absolute path pointing to underleaf.xyz in Tauri app", () => {
    win.__TAURI_INTERNALS__ = {}
    expect(getApiUrl("/api/agent")).toBe("https://underleaf.xyz/api/agent")
    expect(getApiUrl("/api/sessions")).toBe("https://underleaf.xyz/api/sessions")
  })
})
