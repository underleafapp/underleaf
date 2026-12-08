import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readAnalyticsChoice, saveAnalyticsChoice } from "./analytics-choice-client"

describe("analytics-choice-client", () => {
  beforeEach(() => {
    localStorage.clear()
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  afterEach(() => {
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  it("reads and updates telemetry via the desktop bridge and syncs the local marker", async () => {
    const status = vi.fn().mockResolvedValue({
      enabled: true,
      locked: false,
      telemetry: { installId: "id-1", version: "0.4.5" },
    })
    const setEnabled = vi.fn().mockResolvedValue({
      enabled: false,
      locked: false,
    })
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      version: 3,
      telemetry: { status, setEnabled },
    }
    window.__UNDERLEAF_LOCAL__ = {
      apiVersion: 1,
      telemetry: { installId: "id-1", version: "0.4.5" },
    }

    const consentEvents = vi.fn()
    window.addEventListener("underleaf:analytics-consent", consentEvents)

    await expect(readAnalyticsChoice()).resolves.toMatchObject({ enabled: true, locked: false })
    await expect(saveAnalyticsChoice(false)).resolves.toEqual({ enabled: false, locked: false })

    expect(setEnabled).toHaveBeenCalledWith(false)
    expect(window.__UNDERLEAF_LOCAL__?.telemetry).toBeUndefined()
    expect(consentEvents).toHaveBeenCalledTimes(1)

    setEnabled.mockResolvedValueOnce({
      enabled: true,
      locked: false,
      telemetry: { installId: "id-1", version: "0.4.5" },
    })
    await expect(saveAnalyticsChoice(true)).resolves.toMatchObject({ enabled: true, locked: false })
    expect(window.__UNDERLEAF_LOCAL__?.telemetry).toEqual({ installId: "id-1", version: "0.4.5" })
    expect(consentEvents).toHaveBeenCalledTimes(2)

    window.removeEventListener("underleaf:analytics-consent", consentEvents)
  })

  it("rejects in local mode when the desktop bridge is unavailable", async () => {
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1 }
    await expect(readAnalyticsChoice()).rejects.toThrow(/desktop app/i)
    await expect(saveAnalyticsChoice(false)).rejects.toThrow(/desktop app/i)
  })

  it("falls back to browser consent storage outside local mode", async () => {
    await expect(readAnalyticsChoice()).resolves.toEqual({ enabled: true, locked: false })
    await expect(saveAnalyticsChoice(false)).resolves.toEqual({ enabled: false, locked: false })
    await expect(readAnalyticsChoice()).resolves.toEqual({ enabled: false, locked: false })
    await expect(saveAnalyticsChoice(true)).resolves.toEqual({ enabled: true, locked: false })
  })
})
