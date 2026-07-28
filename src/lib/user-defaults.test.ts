import { describe, it, expect, vi, beforeEach } from "vitest"
import { loadBlockDefaults, saveBlockDefaults, clearAllBlockDefaults } from "./user-defaults"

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
      vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("Storage error") })
      expect(loadBlockDefaults()).toEqual({})
    })
  })

  describe("saveBlockDefaults", () => {
    it("persists to localStorage", () => {
      const data = { cover: { title: "Doc" } }
      saveBlockDefaults(data)
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(data)
    })

    it("overwrites previous data", () => {
      saveBlockDefaults({ section: { heading: "A" } })
      saveBlockDefaults({ section: { heading: "B" } })
      expect(loadBlockDefaults()).toEqual({ section: { heading: "B" } })
    })

    it("does not throw on localStorage error", () => {
      vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("Quota exceeded") })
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
      vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => { throw new Error("Error") })
      expect(() => clearAllBlockDefaults()).not.toThrow()
    })
  })
})
