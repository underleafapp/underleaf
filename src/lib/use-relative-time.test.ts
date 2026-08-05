import { describe, it, expect, vi, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { formatRelativeTime, useRelativeTime } from "./use-relative-time"

const BASE = new Date("2026-01-01T12:00:00Z")

afterEach(() => {
  vi.useRealTimers()
})

describe("formatRelativeTime", () => {
  it("formats a valid timestamp with an ago suffix", () => {
    expect(formatRelativeTime(BASE.getTime() - 90_000)).toContain("ago")
  })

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

describe("useRelativeTime", () => {
  it("returns a relative label for a fixed value", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    const { result } = renderHook(() => useRelativeTime(BASE.getTime() - 90_000))
    expect(result.current).toBe("2 minutes ago")
  })

  it("updates the label as time passes", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    const { result } = renderHook(() => useRelativeTime(BASE.getTime() - 90_000))
    expect(result.current).toBe("2 minutes ago")
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(result.current).toBe("3 minutes ago")
  })

  it("clears the interval on unmount", () => {
    const clearSpy = vi.spyOn(globalThis, "clearInterval")
    const { unmount } = renderHook(() => useRelativeTime(Date.now() - 90_000))
    unmount()
    expect(clearSpy).toHaveBeenCalled()
  })

  it("does not schedule an interval when intervalMs is 0", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    const { result } = renderHook(() => useRelativeTime(BASE.getTime() - 90_000, { intervalMs: 0 }))
    expect(result.current).toBe("2 minutes ago")
    act(() => {
      vi.advanceTimersByTime(120_000)
    })
    expect(result.current).toBe("2 minutes ago")
  })

  it("recomputes the label immediately when the value prop changes", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    const { result, rerender } = renderHook(
      ({ value }: { value: number }) => useRelativeTime(value),
      { initialProps: { value: BASE.getTime() - 90_000 } },
    )
    expect(result.current).toBe("2 minutes ago")
    rerender({ value: BASE.getTime() - 30_000 })
    expect(result.current).toBe(formatRelativeTime(BASE.getTime() - 30_000))
  })

  it("returns the fallback for an invalid value without throwing", () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    const { result } = renderHook(() => useRelativeTime("garbage"))
    expect(result.current).toBe("recently")
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(result.current).toBe("recently")
  })
})
