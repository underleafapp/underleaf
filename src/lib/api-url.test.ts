import { describe, it, expect, afterEach } from "vitest"
import { getApiUrl } from "./api-url"

describe("getApiUrl", () => {
  const win = window as unknown as Record<string, unknown>
  const originalDesktop = win.underleafDesktop

  afterEach(() => {
    if (originalDesktop === undefined) {
      delete win.underleafDesktop
    } else {
      win.underleafDesktop = originalDesktop
    }
  })

  it("returns absolute path on website (non-desktop)", () => {
    delete win.underleafDesktop
    const origin = window.location.origin
    expect(getApiUrl("/api/agent")).toBe(`${origin}/api/agent`)
    expect(getApiUrl("/api/sessions")).toBe(`${origin}/api/sessions`)
  })

  it("returns absolute path pointing to underleaf.xyz in desktop app", () => {
    win.underleafDesktop = {}
    expect(getApiUrl("/api/agent")).toBe("https://underleaf.xyz/api/agent")
    expect(getApiUrl("/api/sessions")).toBe("https://underleaf.xyz/api/sessions")
  })
})
