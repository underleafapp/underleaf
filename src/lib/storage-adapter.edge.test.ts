import { describe, it, expect, vi } from "vitest"
import {
  getCurrentFilePath,
  setCurrentFilePath,
  getStorage,
  openInBrowser,
  parseUnderleafFile,
} from "./storage-adapter"
import { isDesktop } from "./desktop-env"

const { openExternalMock } = vi.hoisted(() => ({
  openExternalMock: vi.fn(),
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => false,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: vi.fn(),
  on: vi.fn(),
  openExternal: openExternalMock,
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

describe("isDesktop", () => {
  it("returns false in browser", () => {
    expect(isDesktop()).toBe(false)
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
  it("delegates to the desktop bridge openExternal", async () => {
    await openInBrowser("https://example.com")
    expect(openExternalMock).toHaveBeenCalledWith("https://example.com")
  })
})
