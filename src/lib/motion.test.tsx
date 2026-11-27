import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { motionTokens, REDUCED_MOTION_QUERY, useReducedMotion } from "./motion"

describe("motion system", () => {
  afterEach(() => {
    vi.mocked(window.matchMedia).mockReset().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  })

  it("exposes shared duration and easing tokens", () => {
    expect(motionTokens.duration.standard).toBe(0.3)
    expect(motionTokens.easing.inOut).toBe("easeInOut")
    expect(motionTokens.easing.out).toEqual([0.25, 0.46, 0.45, 0.94])
    expect(motionTokens.easing.standard).toEqual([0.16, 1, 0.3, 1])
  })

  it("tracks the reduced-motion media preference", () => {
    let matches = true
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    const mediaQuery = {
      get matches() {
        return matches
      },
      media: REDUCED_MOTION_QUERY,
      onchange: null,
      addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener)
      }),
      removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener)
      }),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList
    vi.mocked(window.matchMedia).mockReturnValue(mediaQuery)

    const { result, unmount } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(true)

    act(() => {
      matches = false
      listeners.forEach((listener) => listener(new Event("change") as unknown as MediaQueryListEvent))
    })

    expect(result.current).toBe(false)
    unmount()
    expect(mediaQuery.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function))
  })
})
