import { describe, expect, it, vi } from "vitest"
import { createCapabilityFileService, type FileServiceFs } from "./file-service.ts"

function fakeFs(): FileServiceFs {
  return {
    readFileText: vi.fn(),
    writeFileText: vi.fn(),
    listFileNames: vi.fn(),
    unlink: vi.fn(),
    rm: vi.fn(),
    mkdirSync: vi.fn(),
    stat: vi.fn(),
  }
}

describe("capability file service", () => {
  it("limits a root token and expires it", async () => {
    let time = 100
    const fs = fakeFs()
    vi.mocked(fs.readFileText).mockResolvedValue("ok")
    const service = createCapabilityFileService({
      roots: ["/Documents/Underleaf"],
      fs,
      ttlMs: 50,
      now: () => time,
      token: () => "root-token",
    })
    const capability = service.issueRoot("/Documents/Underleaf")
    await expect(service.readText(capability.token, "/Documents/Underleaf/doc.underleaf")).resolves.toBe("ok")
    expect(() => service.requirePath(capability.token, "/Documents/Other/doc.underleaf")).toThrow("Access denied")
    time = 151
    expect(() => service.requirePath(capability.token, "/Documents/Underleaf/doc.underleaf")).toThrow("expired")
  })

  it("keeps a path capability exact and revocable", () => {
    const service = createCapabilityFileService({ roots: ["/Documents/Underleaf"], fs: fakeFs(), token: () => "path-token" })
    const capability = service.issuePath("/tmp/export.underleaf")
    expect(service.requirePath(capability.token, "/tmp/export.underleaf")).toBe(capability.root)
    expect(() => service.requirePath(capability.token, "/tmp/other.underleaf")).toThrow("Access denied")
    service.revoke(capability.token)
    expect(() => service.requirePath(capability.token, "/tmp/export.underleaf")).toThrow("expired")
  })
})
