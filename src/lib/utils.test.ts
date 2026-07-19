import { describe, it, expect } from "vitest"
import { cn, getUserId } from "./utils"

describe("cn", () => {
  it("merges class strings", () => {
    expect(cn("a", "b")).toBe("a b")
  })

  it("handles conditional classes", () => {
    expect(cn("base", false && "hidden", "visible")).toBe("base visible")
  })

  it("handles undefined and null", () => {
    expect(cn("a", undefined, null, "b")).toBe("a b")
  })

  it("returns empty string for no inputs", () => {
    expect(cn()).toBe("")
  })
})

describe("getUserId", () => {
  it("generates and persists a user ID", () => {
    const id = getUserId()
    expect(id).toBeTruthy()
    expect(typeof id).toBe("string")
    expect(getUserId()).toBe(id)
  })

  it("returns existing ID from localStorage", () => {
    localStorage.setItem("underleaf_user_id", "test-id")
    expect(getUserId()).toBe("test-id")
  })
})
