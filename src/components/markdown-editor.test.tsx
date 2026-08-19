import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { MarkdownEditor } from "./markdown-editor"
import { SlashCommandProvider } from "./slash-command-context"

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

  it("inserts a block from a slash query in source mode", async () => {
    const insertBlock = vi.fn(() => true)
    function Harness() {
      const [value, setValue] = useState("")
      return (
        <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true }}>
          <MarkdownEditor value={value} onChange={setValue} enableSlashCommands />
        </SlashCommandProvider>
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(0, 0)
    fireEvent.keyDown(textarea, { key: "/" })
    fireEvent.change(textarea, { target: { value: "/section", selectionStart: 8, selectionEnd: 8 } })

    await waitFor(() => expect(screen.getByRole("option", { name: /Section/ })).toHaveAttribute("aria-selected", "true"))
    fireEvent.keyDown(textarea, { key: "Enter" })

    expect(insertBlock).toHaveBeenCalledWith("section")
    expect(textarea).toHaveValue("")
  })

  it("keeps slash literal when commands are not enabled for the field", async () => {
    const user = userEvent.setup()
    render(<MarkdownEditor value="" onChange={vi.fn()} />)
    await user.click(screen.getByText("Source"))
    await user.type(screen.getByRole("textbox"), "/")
    expect(screen.queryByRole("listbox", { name: "Insert block" })).not.toBeInTheDocument()
  })

  it("restores the exact query when insertion becomes unavailable", async () => {
    const insertBlock = vi.fn(() => false)
    function Harness() {
      const [value, setValue] = useState("")
      return (
        <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true }}>
          <MarkdownEditor value={value} onChange={setValue} enableSlashCommands />
        </SlashCommandProvider>
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(0, 0)
    fireEvent.keyDown(textarea, { key: "/" })
    fireEvent.change(textarea, { target: { value: "/section", selectionStart: 8, selectionEnd: 8 } })

    await waitFor(() => expect(screen.getByRole("option", { name: /Section/ })).toHaveAttribute("aria-selected", "true"))
    fireEvent.keyDown(textarea, { key: "Enter" })

    expect(insertBlock).toHaveBeenCalledWith("section")
    expect(textarea).toHaveValue("/section")
    expect(screen.getByRole("listbox", { name: "Insert block" })).toBeInTheDocument()
  })

  it("does not trigger commands in a non-empty source line", () => {
    render(
      <SlashCommandProvider actions={{ insertBlock: vi.fn(() => true), canInsertBlock: () => true }}>
        <MarkdownEditor value="https://example.com" onChange={vi.fn()} enableSlashCommands />
      </SlashCommandProvider>,
    )
    fireEvent.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    fireEvent.keyDown(textarea, { key: "/" })

    expect(screen.queryByRole("listbox", { name: "Insert block" })).not.toBeInTheDocument()
  })

  it("opens source commands from virtual-keyboard input without keydown", () => {
    function Harness() {
      const [value, setValue] = useState("")
      return (
        <SlashCommandProvider actions={{ insertBlock: vi.fn(() => true), canInsertBlock: () => true }}>
          <MarkdownEditor value={value} onChange={setValue} enableSlashCommands />
        </SlashCommandProvider>
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByText("Source"))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement

    fireEvent.input(textarea, {
      target: { value: "/", selectionStart: 1, selectionEnd: 1 },
      data: "/",
      inputType: "insertText",
    })

    expect(screen.getByRole("listbox", { name: "Insert block" })).toBeInTheDocument()
  })
})
