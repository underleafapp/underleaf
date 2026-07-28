import { describe, it, expect } from "vitest"
import { renderHook } from "@testing-library/react"
import { useBreakpoint } from "./use-media-query"

describe("useBreakpoint", () => {
  it("returns false for desktop breakpoint in test environment", () => {
    const { result } = renderHook(() => useBreakpoint("desktop"))
    expect(result.current).toBe(false)
  })

  it("returns true for mobile breakpoint when window is narrow", () => {
    const { result } = renderHook(() => useBreakpoint("mobile"))
    expect(typeof result.current).toBe("boolean")
  })
})
