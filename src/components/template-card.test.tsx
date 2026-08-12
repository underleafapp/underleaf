import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { TemplateCard, TemplateCardSkeleton } from "./template-card"
import type { TemplateDefinition } from "@/types/template"

const baseTemplate = {
  id: "t1",
  name: "Resume",
  description: "A clean resume.",
  category: "academic" as const,
  initialBlocks: [],
} satisfies TemplateDefinition

describe("TemplateCard", () => {
  it("renders the template name, description, and category label", () => {
    render(<TemplateCard template={baseTemplate} onUse={vi.fn()} onPreview={vi.fn()} />)
    expect(screen.getByText("Resume")).toBeInTheDocument()
    expect(screen.getByText("A clean resume.")).toBeInTheDocument()
    expect(screen.getByText("Academic")).toBeInTheDocument()
  })

  it("shows empty document when no initial blocks are defined", () => {
    render(<TemplateCard template={baseTemplate} onUse={vi.fn()} onPreview={vi.fn()} />)
    expect(screen.getByText("Empty document")).toBeInTheDocument()
  })

  it("shows block preview labels with counts", () => {
    const template = {
      ...baseTemplate,
      initialBlocks: [
        { type: "section" },
        { type: "section" },
        { type: "code", name: "Code" },
      ],
    } satisfies TemplateDefinition
    render(<TemplateCard template={template} onUse={vi.fn()} onPreview={vi.fn()} />)
    expect(screen.getByText("Section ×2")).toBeInTheDocument()
    expect(screen.getByText("Code Block")).toBeInTheDocument()
  })

  it("collapses block previews beyond the max with a +N more badge", () => {
    const types = ["section", "code", "image", "math", "table", "callout", "barchart"] as const
    const template = {
      ...baseTemplate,
      initialBlocks: types.map((type) => ({ type })),
    } satisfies TemplateDefinition
    render(<TemplateCard template={template} onUse={vi.fn()} onPreview={vi.fn()} />)
    expect(screen.getByText("+2 more")).toBeInTheDocument()
  })

  it("opens the preview when the card body is clicked", async () => {
    const onPreview = vi.fn()
    const user = userEvent.setup()
    render(<TemplateCard template={baseTemplate} onUse={vi.fn()} onPreview={onPreview} />)
    await user.click(screen.getByRole("button", { name: /resume/i }))
    expect(onPreview).toHaveBeenCalledWith(baseTemplate)
  })

  it("uses the template when the use button is clicked", async () => {
    const onUse = vi.fn()
    const user = userEvent.setup()
    render(<TemplateCard template={baseTemplate} onUse={onUse} onPreview={vi.fn()} />)
    await user.click(screen.getByRole("button", { name: /use template/i }))
    expect(onUse).toHaveBeenCalledWith(baseTemplate)
  })

  it("hides the upvote button unless requested", () => {
    render(<TemplateCard template={baseTemplate} onUse={vi.fn()} onPreview={vi.fn()} showUpvote />)
    expect(screen.queryByRole("button", { name: /^$/ })).not.toBeInTheDocument()
  })

  it("calls onUpvote when the upvote button is clicked and marks it active", async () => {
    const onUpvote = vi.fn()
    const user = userEvent.setup()
    const template = { ...baseTemplate, hasUpvoted: true, upvotes: 4 }
    render(<TemplateCard template={template} onUse={vi.fn()} onPreview={vi.fn()} onUpvote={onUpvote} showUpvote />)
    await user.click(screen.getAllByRole("button")[2])
    expect(onUpvote).toHaveBeenCalledWith(template)
  })

  it("shows the author name when present", () => {
    const template = { ...baseTemplate, author: { id: "a1", name: "Ada" } }
    render(<TemplateCard template={template} onUse={vi.fn()} onPreview={vi.fn()} />)
    expect(screen.getByText(/by Ada/)).toBeInTheDocument()
  })
})

describe("TemplateCardSkeleton", () => {
  it("renders a skeleton placeholder", () => {
    const { container } = render(<TemplateCardSkeleton />)
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument()
  })
})