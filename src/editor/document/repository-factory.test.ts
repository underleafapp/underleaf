import { describe, expect, it } from "vitest"

import { CloudDocumentRepository } from "./cloud-document-repository"
import { createDocumentRepository, createDocumentRepositoryProvider } from "./repository-factory"

describe("document repository factory", () => {
  it("creates the cloud repository", () => {
    expect(createDocumentRepository()).toBeInstanceOf(CloudDocumentRepository)
  })

  it("exposes an immutable injectable provider", () => {
    const provider = createDocumentRepositoryProvider()
    expect(provider.repository).toBeInstanceOf(CloudDocumentRepository)
    expect(Object.isFrozen(provider)).toBe(true)
  })
})
