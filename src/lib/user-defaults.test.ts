import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, renderHook } from "@testing-library/react"
import {
  loadBlockDefaults,
  saveBlockDefaults,
  clearAllBlockDefaults,
  useUserDefaults,
} from "./user-defaults"

const STORAGE_KEY = "underleaf-block-defaults:v1"

describe("user-defaults", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe("loadBlockDefaults", () => {
    it("returns empty object when nothing stored", () => {
      expect(loadBlockDefaults()).toEqual({})
    })

    it("returns parsed stored data", () => {
      const data = { section: { heading: "Default" }, code: { language: "python" } }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      expect(loadBlockDefaults()).toEqual(data)
    })

    it("returns empty object when JSON is invalid", () => {
      localStorage.setItem(STORAGE_KEY, "not-json")
      expect(loadBlockDefaults()).toEqual({})
    })

    it("returns empty object when localStorage throws", () => {
      vi.spyOn(localStorage, "getItem").mockImplementationOnce(() => { throw new Error("Storage error") })
      expect(loadBlockDefaults()).toEqual({})
    })
  })

  describe("saveBlockDefaults", () => {
    it("persists to localStorage", () => {
      const data = { section: { heading: "Doc" } }
      saveBlockDefaults(data)
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(data)
    })

    it("overwrites previous data", () => {
      saveBlockDefaults({ section: { heading: "A" } })
      saveBlockDefaults({ section: { heading: "B" } })
      expect(loadBlockDefaults()).toEqual({ section: { heading: "B" } })
    })

    it("does not throw on localStorage error", () => {
      vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => { throw new Error("Quota exceeded") })
      expect(() => saveBlockDefaults({ section: {} })).not.toThrow()
    })
  })

  describe("clearAllBlockDefaults", () => {
    it("removes key from localStorage", () => {
      saveBlockDefaults({ section: {} })
      clearAllBlockDefaults()
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    })

    it("does not throw when key is missing", () => {
      expect(() => clearAllBlockDefaults()).not.toThrow()
    })

    it("does not throw on localStorage error", () => {
      vi.spyOn(localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("Error") })
      expect(() => clearAllBlockDefaults()).not.toThrow()
    })
  })

  describe("useUserDefaults", () => {
    it("starts with stored block defaults", () => {
      saveBlockDefaults({ section: { heading: "Stored" } })
      const { result } = renderHook(() => useUserDefaults())
      expect(result.current.blockDefaults).toEqual({ section: { heading: "Stored" } })
    })

    it("saveBlockDefault merges data into an existing per-type entry", () => {
      saveBlockDefaults({ section: { heading: "A" } })
      const { result } = renderHook(() => useUserDefaults())
      act(() => result.current.saveBlockDefault("section", { numbering: true }))
      expect(result.current.blockDefaults).toEqual({
        section: { heading: "A", numbering: true },
      })
    })

    it("saveBlockDefault creates a new per-type entry when none exists", () => {
      const { result } = renderHook(() => useUserDefaults())
      act(() => result.current.saveBlockDefault("code", { language: "python" }))
      expect(result.current.blockDefaults).toEqual({ code: { language: "python" } })
    })

    it("saveBlockDefault persists changes to localStorage", () => {
      const { result } = renderHook(() => useUserDefaults())
      act(() => result.current.saveBlockDefault("code", { language: "rust" }))
      expect(loadBlockDefaults()).toEqual({ code: { language: "rust" } })
    })

    it("clearBlockDefault removes only the given type", () => {
      saveBlockDefaults({ section: { heading: "A" }, code: { language: "py" } })
      const { result } = renderHook(() => useUserDefaults())
      act(() => result.current.clearBlockDefault("section"))
      expect(result.current.blockDefaults).toEqual({ code: { language: "py" } })
    })

    it("clearBlockDefault leaves other types intact in localStorage", () => {
      saveBlockDefaults({ section: { heading: "A" }, code: { language: "py" } })
      const { result } = renderHook(() => useUserDefaults())
      act(() => result.current.clearBlockDefault("section"))
      expect(loadBlockDefaults()).toEqual({ code: { language: "py" } })
    })

    it("mergeDefaults overlays stored defaults onto the defaults argument", () => {
      saveBlockDefaults({ section: { heading: "Stored" } })
      const { result } = renderHook(() => useUserDefaults())
      expect(result.current.mergeDefaults("section", { heading: "Default", color: "blue" })).toEqual({
        heading: "Stored",
        color: "blue",
      })
    })

    it("mergeDefaults returns the defaults argument when no stored defaults exist", () => {
      const { result } = renderHook(() => useUserDefaults())
      const defaults = { heading: "Default" }
      expect(result.current.mergeDefaults("section", defaults)).toBe(defaults)
    })
  })
})
