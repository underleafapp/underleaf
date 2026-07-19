import { describe, it, expect } from "vitest"
import { CompileError } from "./typst"

describe("CompileError", () => {
  it("has correct name and message", () => {
    const err = new CompileError("test error", "details")
    expect(err.name).toBe("CompileError")
    expect(err.message).toBe("test error")
    expect(err.details).toBe("details")
  })

  it("works without details", () => {
    const err = new CompileError("simple error")
    expect(err.details).toBeUndefined()
  })
})
