import { describe, it, expect, beforeEach, vi } from "vitest"
import { copyText } from "@/lib/clipboard"

describe("copyText", () => {
  beforeEach(() => {
    vi.mocked(navigator.clipboard.writeText).mockClear()
  })

  it("copies the given text and returns true on success", async () => {
    await expect(copyText("hello")).resolves.toBe(true)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("hello")
  })

  it("returns false when the clipboard write fails", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error("denied"))
    await expect(copyText("hello")).resolves.toBe(false)
  })

  it("returns false when the clipboard is unavailable", async () => {
    const original = navigator.clipboard
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    })
    await expect(copyText("hello")).resolves.toBe(false)
    Object.defineProperty(navigator, "clipboard", {
      value: original,
      configurable: true,
    })
  })
})