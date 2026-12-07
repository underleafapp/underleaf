import { describe, expect, it } from "vitest"
import { formatBytes } from "./open-file-picker"

describe("formatBytes", () => {
  it("formats binary sizes", () => {
    expect(formatBytes(0)).toBe("0 B")
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(1536)).toBe("1.5 KiB")
    expect(formatBytes(5 * 1024 * 1024)).toBe("5 MiB")
  })
})
