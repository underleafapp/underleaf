import { describe, it, expect, beforeEach } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { loadBlockDefaults, useUserDefaults } from "./user-defaults"

const STORAGE_KEY = "underleaf-block-defaults:v1"

describe("user defaults malformed persistence", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it.each(["null", "[]", '"text"', "42", "true"])(
    "treats valid JSON with the wrong top-level shape as empty: %s",
    (raw) => {
      localStorage.setItem(STORAGE_KEY, raw)
      expect(loadBlockDefaults()).toEqual({})
    },
  )

  it("drops malformed per-block entries while preserving valid defaults", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      section: { heading: "Stored" },
      code: null,
      cover: ["not", "an", "object"],
      problem: "bad",
    }))

    expect(loadBlockDefaults()).toEqual({ section: { heading: "Stored" } })
  })

  it("initializes the hook safely from a malformed but parseable payload", () => {
    localStorage.setItem(STORAGE_KEY, "null")
    const { result } = renderHook(() => useUserDefaults())

    expect(result.current.blockDefaults).toEqual({})
    expect(() => {
      act(() => result.current.saveBlockDefault("section", { heading: "Recovered" }))
    }).not.toThrow()
    expect(result.current.blockDefaults).toEqual({ section: { heading: "Recovered" } })
  })
})
