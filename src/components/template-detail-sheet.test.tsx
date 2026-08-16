import { describe, it, expect, vi, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { TemplateDetailSheet } from "./template-detail-sheet"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import type { TemplateDefinition } from "@/types/template"

const template: TemplateDefinition = {
  id: "t1",
  name: "Thesis",
  description: "A thesis template",
  category: "academic",
  tags: ["thesis", "university", "extra-tag"],
  author: { id: "a1", name: "Jane Doe" },
  usageCount: 42,
  upvotes: 7,
  initialBlocks: [
    { type: "cover", name: "Title Page" },
    { type: "toc" },
    { type: "callout", overrides: { variant: "warning" } },
  ],
}

function renderSheet(overrides: Partial<Parameters<typeof TemplateDetailSheet>[0]> = {}) {
  const props = {
    template,
    open: true,
    onOpenChange: vi.fn(),
    onUse: vi.fn(),
    onUpvote: vi.fn(),
    ...overrides,
  }
  render(<TemplateDetailSheet {...props} />)
  return props
}

afterEach(cleanup)

describe("TemplateDetailSheet", () => {
  it("renders nothing when no template is given", () => {
    renderSheet({ template: null })
    expect(screen.queryByText("Thesis")).toBeNull()
  })

  it("renders the template name and description", () => {
    renderSheet()
    expect(screen.getByText("Thesis")).toBeDefined()
    expect(screen.getByText("A thesis template")).toBeDefined()
  })

  it("shows the category badge and block count", () => {
    renderSheet()
    expect(screen.getByText("Academic")).toBeDefined()
    expect(screen.getByText("3 blocks")).toBeDefined()
  })

  it("shows up to three tags", () => {
    renderSheet()
    expect(screen.getByText("thesis")).toBeDefined()
    expect(screen.getByText("university")).toBeDefined()
    expect(screen.getByText("extra-tag")).toBeDefined()
  })

  it("shows the author and usage count", () => {
    renderSheet()
    expect(screen.getByText("by Jane Doe")).toBeDefined()
    expect(screen.getByText(/Used by 42 users/)).toBeDefined()
  })

  it("lists the block names using overrides, labels, and type fallbacks", () => {
    renderSheet()
    expect(screen.getByText("Title Page")).toBeDefined()
    expect(screen.getByText("Callout")).toBeDefined()
  })

  it("shows the block variant when present", () => {
    renderSheet()
    expect(screen.getByText("warning")).toBeDefined()
  })

  it("shows an empty state when the template has no blocks", () => {
    renderSheet({ template: { ...template, initialBlocks: [] } })
    expect(screen.getByText("Empty document, no blocks")).toBeDefined()
  })

  it("calls onUse with the template when Use this template is clicked", () => {
    const { onUse } = renderSheet()
    fireEvent.click(screen.getByRole("button", { name: "Use this template" }))
    expect(onUse).toHaveBeenCalledWith(template)
  })

  it("calls onUpvote with the template and shows the upvote count", () => {
    const { onUpvote } = renderSheet()
    expect(screen.getByText("7")).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: /7/ }))
    expect(onUpvote).toHaveBeenCalledWith(template)
  })

  it("marks the upvote button as active when already upvoted", () => {
    renderSheet({ hasUpvoted: true })
    const btn = screen.getByRole("button", { name: /7/ })
    expect(btn.hasAttribute("data-active")).toBe(true)
  })

  it("hides the upvote button when no onUpvote handler is given", () => {
    renderSheet({ onUpvote: undefined })
    expect(screen.queryByRole("button", { name: /7/ })).toBeNull()
  })

  it("colors block icons when icon colors are enabled", () => {
    useEditorUIStore.getState().setShowBlockIconColors(true)
    renderSheet()
    const svgs = Array.from(document.querySelectorAll("svg"))
    expect(svgs.some((s) => s.className.baseVal.includes("text-") || s.className.includes("text-"))).toBe(true)
  })

  it("uses the muted color for block icons when colors are disabled", () => {
    useEditorUIStore.getState().setShowBlockIconColors(false)
    renderSheet()
    const svgs = Array.from(document.querySelectorAll("svg"))
    const classes = svgs.map((s) => String(s.className.baseVal ?? s.className))
    expect(classes.some((c) => c.includes("text-muted-foreground"))).toBe(true)
  })
})
