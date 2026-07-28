import { describe, it, expect, vi } from "vitest"
import {
  getCurrentFilePath,
  setCurrentFilePath,
  getStorage,
  isTauriEnv,
  openInBrowser,
  parseUnderleafFile,
} from "./storage-adapter"

vi.mock("@/lib/is-tauri", () => ({
  isTauri: () => false,
}))

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}))

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}))

describe("parseUnderleafFile forward-compat", () => {
  it("handles file with agentSessionId alone", () => {
    const result = parseUnderleafFile(JSON.stringify({
      format: "underleaf",
      version: 3,
      title: "Session Test",
      blocks: [],
      pdfOptions: {},
      images: {},
      agentSessionId: "session-abc",
      metadata: { createdAt: 0, updatedAt: 0 },
    }))
    expect(result).not.toHaveProperty("error")
  })
})

describe("getCurrentFilePath / setCurrentFilePath", () => {
  it("returns null by default", () => {
    expect(getCurrentFilePath()).toBeNull()
  })

  it("returns set value", () => {
    setCurrentFilePath("/path/to/doc.underleaf")
    expect(getCurrentFilePath()).toBe("/path/to/doc.underleaf")
  })

  it("can be set to null", () => {
    setCurrentFilePath("/path")
    setCurrentFilePath(null)
    expect(getCurrentFilePath()).toBeNull()
  })
})

describe("isTauriEnv", () => {
  it("returns false in browser", () => {
    expect(isTauriEnv()).toBe(false)
  })
})

describe("getStorage", () => {
  it("returns web storage in browser", () => {
    const storage = getStorage()
    expect(storage.save).toBeDefined()
    expect(storage.load).toBeDefined()
    expect(storage.delete).toBeDefined()
    expect(storage.list).toBeDefined()
    expect(storage.saveVersionSnapshot).toBeDefined()
    expect(storage.getVersionSnapshots).toBeDefined()
    expect(storage.getSnapshotChain).toBeDefined()
    expect(storage.deleteVersionSnapshot).toBeDefined()
    expect(storage.setCloudVersion).toBeDefined()
  })
})

describe("openInBrowser", () => {
  it("opens window in non-Tauri env", () => {
    const openSpy = vi.fn()
    vi.stubGlobal("window", { open: openSpy })
    openInBrowser("https://example.com")
    expect(openSpy).toHaveBeenCalledWith("https://example.com", "_blank")
    vi.unstubAllGlobals()
  })
})
