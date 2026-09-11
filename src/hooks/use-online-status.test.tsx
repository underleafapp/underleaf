import { act, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useOnlineStatus } from "./use-online-status"
import { createFakeOnlinePort } from "@/test/fake-online-port"

describe("useOnlineStatus", () => {
  it("reads and follows an injected online port", () => {
    const port = createFakeOnlinePort(false)
    const { result } = renderHook(() => useOnlineStatus(port))

    expect(result.current).toBe(false)
    act(() => port.setOnline(true))
    expect(result.current).toBe(true)
  })

  it("unsubscribes from the injected port on unmount", () => {
    const port = createFakeOnlinePort(true)
    const { unmount } = renderHook(() => useOnlineStatus(port))

    expect(port.listenerCount()).toBe(1)
    unmount()
    expect(port.listenerCount()).toBe(0)
  })
})
