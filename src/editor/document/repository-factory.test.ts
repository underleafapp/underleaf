import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/desktop-env", () => ({ isDesktop: () => false }))

import { CloudDocumentRepository } from "./cloud-document-repository"
import { ElectronFileDocumentRepository } from "./electron-file-document-repository"
import { createDocumentRepository, createDocumentRepositoryProvider } from "./repository-factory"

describe("document repository factory", () => {
  it("selects the application adapter once at the composition boundary", () => {
    expect(createDocumentRepository()).toBeInstanceOf(CloudDocumentRepository)
    expect(createDocumentRepository({ target: "local" })).toBeInstanceOf(ElectronFileDocumentRepository)
  })

  it("exposes an immutable injectable provider", () => {
    const provider = createDocumentRepositoryProvider({ target: "cloud" })
    expect(provider.repository).toBeInstanceOf(CloudDocumentRepository)
    expect(Object.isFrozen(provider)).toBe(true)
  })
})

