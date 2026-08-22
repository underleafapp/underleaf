import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { MarkdownEditor } from "./markdown-editor"
import { SlashCommandProvider, type SlashCommandActions } from "./slash-command-context"

function slashActions(): SlashCommandActions {
  return {
    insertBlock: vi.fn(() => true),
    canInsertBlock: () => true,
    beginTransaction: vi.fn(),
    cancelTransaction: vi.fn(),
  }
}

describe("MarkdownEditor focus submit keys", () => {
  it("falls back to a plain textarea that submits on Enter at the end", () => {
    const onSubmitAtEnd = vi.fn(() => true)
    const onChange = vi.fn()
    render(<MarkdownEditor value="hello" onChange={onChange} onSubmitAtEnd={onSubmitAtEnd} />)
    fireEvent.click(screen.getByRole("button", { name: "Source" }))

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(5, 5)
    fireEvent.keyDown(textarea, { key: "Enter" })

    expect(onSubmitAtEnd).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("does not submit when the caret is mid-text or Shift is held", () => {
    const onSubmitAtEnd = vi.fn(() => true)
    render(<MarkdownEditor value="hello" onChange={vi.fn()} onSubmitAtEnd={onSubmitAtEnd} />)
    fireEvent.click(screen.getByRole("button", { name: "Source" }))

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(2, 2)
    fireEvent.keyDown(textarea, { key: "Enter" })
    expect(onSubmitAtEnd).not.toHaveBeenCalled()

    textarea.setSelectionRange(5, 5)
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true })
    expect(onSubmitAtEnd).not.toHaveBeenCalled()
  })

  it("submits from source mode with slash commands enabled", () => {
    const onSubmitAtEnd = vi.fn(() => true)
    render(
      <SlashCommandProvider actions={slashActions()}>
        <MarkdownEditor value="body" onChange={vi.fn()} enableSlashCommands onSubmitAtEnd={onSubmitAtEnd} />
      </SlashCommandProvider>,
    )

    fireEvent.click(screen.getByRole("button", { name: "Source" }))
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    textarea.setSelectionRange(4, 4)
    fireEvent.keyDown(textarea, { key: "Enter" })

    expect(onSubmitAtEnd).toHaveBeenCalledTimes(1)
  })

  it("reports an empty document on Backspace", () => {
    const onDeleteEmpty = vi.fn(() => true)
    render(<MarkdownEditor value="" onChange={vi.fn()} onDeleteEmpty={onDeleteEmpty} />)
    fireEvent.click(screen.getByRole("button", { name: "Source" }))

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    fireEvent.keyDown(textarea, { key: "Backspace" })

    expect(onDeleteEmpty).toHaveBeenCalledTimes(1)
  })

  it("ignores Backspace when the document has content", () => {
    const onDeleteEmpty = vi.fn(() => true)
    render(<MarkdownEditor value="text" onChange={vi.fn()} onDeleteEmpty={onDeleteEmpty} />)
    fireEvent.click(screen.getByRole("button", { name: "Source" }))

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement
    fireEvent.keyDown(textarea, { key: "Backspace" })

    expect(onDeleteEmpty).not.toHaveBeenCalled()
  })
})
