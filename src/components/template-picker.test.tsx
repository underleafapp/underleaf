import { describe, it, expect, vi, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { TemplatePicker } from "./template-picker"
import type { TemplateDefinition } from "@/types/template"

vi.mock("@/lib/template-registry", () => ({
  getBuiltInTemplates: vi.fn(() => [
    {
      id: "blank",
      name: "Blank Canvas",
      description: "Start from scratch",
      category: "blank",
      content: [{ id: "one", type: "p", children: [{ text: "" }] }],
    },
    {
      id: "academic-thesis",
      name: "Thesis",
      description: "A thesis template",
      category: "academic",
      content: [{ id: "cover", type: "cover", children: [{ text: "" }] }, { id: "toc", type: "toc", children: [{ text: "" }] }],
    },
    {
      id: "report-simple",
      name: "Simple Report",
      description: "A simple report",
      category: "report",
      content: [],
    },
  ]),
}))

const customTemplate: TemplateDefinition = {
  id: "custom-mine",
  name: "My Template",
  description: "Mine",
  category: "custom",
  content: [],
}

function renderPicker(overrides: Partial<Parameters<typeof TemplatePicker>[0]> = {}) {
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    onSelect: vi.fn(),
    onDeleteCustom: vi.fn(),
    customTemplates: [customTemplate],
    ...overrides,
  }
  const utils = render(<TemplatePicker {...props} />)
  return { props, ...utils }
}

afterEach(cleanup)

describe("TemplatePicker", () => {
  it("renders built-in templates and the All tab", () => {
    renderPicker()
    expect(screen.getByText("New from Template")).toBeDefined()
    expect(screen.getByText("Blank Canvas")).toBeDefined()
    expect(screen.getByText("Thesis")).toBeDefined()
    expect(screen.getByText("Simple Report")).toBeDefined()
    expect(screen.getByRole("tab", { name: /All/i })).toBeDefined()
  })

  it("renders custom templates alongside built-ins", () => {
    renderPicker()
    expect(screen.getByText("My Template")).toBeDefined()
  })

  it("deduplicates custom templates that shadow a built-in id", () => {
    const duplicate: TemplateDefinition = {
      id: "blank",
      name: "Shadow Blank",
      description: "dup",
      category: "custom",
      content: [],
    }
    renderPicker({ customTemplates: [customTemplate, duplicate] })
    expect(screen.queryByText("Shadow Blank")).toBeNull()
  })

  it("filters templates by search query", () => {
    renderPicker()
    fireEvent.change(screen.getByRole("searchbox", { name: /Search templates/i }), { target: { value: "thes" } })
    expect(screen.getByText("Thesis")).toBeDefined()
    expect(screen.queryByText("Simple Report")).toBeNull()
    expect(screen.queryByText("Blank Canvas")).toBeNull()
  })

  it("shows an empty state when no template matches the search", () => {
    renderPicker()
    fireEvent.change(screen.getByRole("searchbox", { name: /Search templates/i }), { target: { value: "zzz" } })
    expect(screen.queryByText("Thesis")).toBeNull()
    expect(screen.getByText("No templates match your search.")).toBeDefined()
  })

  it("keeps search results within the active category tab", () => {
    renderPicker()
    fireEvent.click(screen.getByRole("tab", { name: /Academic/i }))
    fireEvent.change(screen.getByRole("searchbox", { name: /Search templates/i }), { target: { value: "report" } })
    expect(screen.queryByText("Simple Report")).toBeNull()
    expect(screen.getByText("No templates match your search.")).toBeDefined()
  })

  it("searches across categories on the All tab", () => {
    renderPicker()
    fireEvent.change(screen.getByRole("searchbox", { name: /Search templates/i }), { target: { value: "report" } })
    expect(screen.getByText("Simple Report")).toBeDefined()
    expect(screen.queryByText("Thesis")).toBeNull()
    expect(screen.queryByText("Blank Canvas")).toBeNull()
  })

  it("selects a template and closes the dialog", () => {
    const { props } = renderPicker()
    fireEvent.click(screen.getByText("Thesis").closest("button")!)
    expect(props.onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "academic-thesis" }),
    )
    expect(props.onOpenChange).toHaveBeenCalledWith(false)
  })

  it("filters templates by category tab", () => {
    renderPicker()
    fireEvent.click(screen.getByRole("tab", { name: /Academic/i }))
    expect(screen.getByText("Thesis")).toBeDefined()
    expect(screen.queryByText("Simple Report")).toBeNull()
    expect(screen.queryByText("Blank Canvas")).toBeNull()
  })

  it("shows the custom category for custom templates", () => {
    renderPicker()
    fireEvent.click(screen.getByRole("tab", { name: /Custom/i }))
    expect(screen.getByText("My Template")).toBeDefined()
    expect(screen.queryByText("Thesis")).toBeNull()
  })

  it("deletes a custom template via the trash button", () => {
    const { props } = renderPicker()
    fireEvent.click(screen.getAllByTitle("Delete template")[0])
    expect(props.onDeleteCustom).toHaveBeenCalledWith(
      expect.objectContaining({ id: "custom-mine" }),
    )
  })

  it("does not show delete buttons without an onDeleteCustom handler", () => {
    renderPicker({ onDeleteCustom: undefined, customTemplates: undefined })
    expect(screen.queryAllByTitle("Delete template")).toHaveLength(0)
  })

  it("renders the node count for templates with content", () => {
    renderPicker()
    expect(screen.getByText("2 nodes")).toBeDefined()
    expect(screen.getByText("1 node")).toBeDefined()
  })

  it("omits the node count for empty templates", () => {
    renderPicker()
    const report = screen.getByText("Simple Report").closest("div")!
    expect(report.textContent).not.toContain("0 nodes")
  })
})
