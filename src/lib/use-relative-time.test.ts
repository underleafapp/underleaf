import { describe, it, expect, vi, afterEach } from "vitest"
import { formatRelativeTime } from "./use-relative-time"

const BASE = new Date("2026-01-01T12:00:00Z")

afterEach(() => {
  vi.useRealTimers()
})

describe("formatRelativeTime", () => {

  it("formats a Date instance", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    expect(formatRelativeTime(new Date(BASE.getTime() - 90_000))).toBe("2 minutes ago")
  })

  it("falls back for NaN", () => {
    expect(formatRelativeTime(NaN)).toBe("recently")
  })

  it("falls back for an invalid string", () => {
    expect(formatRelativeTime("not-a-date")).toBe("recently")
  })

  it("uses the custom fallback", () => {
    expect(formatRelativeTime(NaN, "just now")).toBe("just now")
  })
})
