import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { LegalDocumentContent } from "./legal-document"
import { privacyDocument } from "./privacy-content"
import { termsDocument } from "./terms-content"

describe("legal document content", () => {
  it.each([
    [privacyDocument, "Privacy Policy", 11],
    [termsDocument, "Terms of Service", 16],
  ])("keeps %s metadata and section anchors aligned", (config, title, sectionCount) => {
    expect(config.title).toBe(title)
    expect(config.items).toHaveLength(sectionCount)

    render(<LegalDocumentContent document={config} />)

    expect(screen.getByRole("heading", { name: title, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(`Last updated: ${config.lastUpdated}`)).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(sectionCount)
    const sectionIds = Array.from(documentForTest().querySelectorAll("h2")).map((heading) => heading.id)
    expect(sectionIds).toEqual(config.items.map((item) => item.href.slice(1)))
  })
})

function documentForTest() {
  return globalThis.document
}
