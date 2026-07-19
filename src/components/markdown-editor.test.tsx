import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MarkdownEditor } from "./markdown-editor"

vi.mock("@/components/rich-text-editor", () => ({
  RichTextEditor: ({ value, onChange }: any) => (
    <textarea
      data-testid="rich-text-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}))

describe("MarkdownEditor", () => {
  it("renders in rich text mode by default", () => {
    render(<MarkdownEditor value="hello" onChange={() => {}} />)
    expect(screen.getByText("Rich Text")).toBeInTheDocument()
    expect(screen.getByTestId("rich-text-editor")).toBeInTheDocument()
  })

  it("switches to source mode when Source button is clicked", async () => {
    const user = userEvent.setup()
    render(<MarkdownEditor value="hello" onChange={() => {}} />)
    await user.click(screen.getByText("Source"))
    expect(screen.getByRole("textbox")).toBeInTheDocument()
  })

  it("shows active state on the current mode button", () => {
    render(<MarkdownEditor value="hello" onChange={() => {}} />)
    const richBtn = screen.getByText("Rich Text").closest("button")
    expect(richBtn!.className).toContain("bg-primary")
  })

  it("calls onChange when source text changes", async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<MarkdownEditor value="" onChange={onChange} />)
    await user.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox")
    await user.type(textarea, "a")
    expect(onChange).toHaveBeenCalled()
  })

  it("inserts 2 spaces on Tab key in source mode", async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<MarkdownEditor value="" onChange={onChange} />)
    await user.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    await user.type(textarea, "{Tab}")
    expect(textarea.value).toBe("  ")
  })
})
