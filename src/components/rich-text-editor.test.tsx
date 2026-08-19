import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"

const mockSetContent = vi.fn()
const mockGetHTML = vi.fn().mockReturnValue("<p>hello</p>")
const mockFocus = vi.fn()
const mockRun = vi.fn()
const mockIsActive = vi.fn().mockReturnValue(false)

function createMockView() {
  const transaction = {
    insertText: vi.fn(),
    delete: vi.fn(),
  }
  transaction.insertText.mockReturnValue(transaction)
  transaction.delete.mockReturnValue(transaction)
  return {
    composing: false,
    dom: document.createElement("div"),
    focus: vi.fn(),
    dispatch: vi.fn(),
    coordsAtPos: vi.fn(() => ({ left: 20, right: 20, top: 20, bottom: 40 })),
    state: {
      tr: transaction,
      selection: {
        empty: true,
        from: 1,
        to: 1,
        $from: {
          parentOffset: 0,
          parent: { isTextblock: true, textContent: "", type: { name: "paragraph" } },
        },
      },
      doc: {
        content: { size: 100 },
        resolve: vi.fn(() => ({ sameParent: () => true })),
        textBetween: vi.fn(() => "/"),
      },
    },
  }
}

function createMockEditor() {
  const chainable = () => ({
    focus: () => ({
      toggleBold: () => ({ run: mockRun }),
      toggleItalic: () => ({ run: mockRun }),
      toggleUnderline: () => ({ run: mockRun }),
      toggleCode: () => ({ run: mockRun }),
      toggleSuperscript: () => ({ run: mockRun }),
      toggleSubscript: () => ({ run: mockRun }),
      toggleHighlight: () => ({ run: mockRun }),
      toggleHeading: () => ({ run: mockRun }),
      toggleBulletList: () => ({ run: mockRun }),
      toggleOrderedList: () => ({ run: mockRun }),
      toggleBlockquote: () => ({ run: mockRun }),
      toggleCodeBlock: () => ({ run: mockRun }),
      setLink: () => ({ run: mockRun }),
      run: mockRun,
    }),
    run: mockRun,
  })
  return {
    isEditable: true,
    isFocused: false,
    isActive: mockIsActive,
    chain: () => ({
      ...chainable(),
    }),
    commands: {
      setContent: mockSetContent,
      focus: mockFocus,
    },
    getHTML: mockGetHTML,
    view: createMockView(),
    destroy: vi.fn(),
  }
}

vi.mock("@tiptap/react", () => ({
  useEditor: vi.fn(({ onUpdate: _onUpdate, content: _content, editorProps }) => {
    const editor = createMockEditor()
    editorProps.attributes.class = "prose"
    return editor
  }),
  EditorContent: ({ editor }: any) => {
    if (!editor) return null
    return <div data-testid="editor-content" />
  },
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}))

vi.mock("@/components/slash-command-menu", () => ({
  SLASH_COMMAND_LIST_ID: "slash-command-list",
  SlashCommandMenu: ({ query, onSelect }: { query: string; onSelect: (type: string) => void }) => (
    <button type="button" data-testid="slash-menu" onClick={() => onSelect("section")}>Insert {query}</button>
  ),
}))

vi.mock("@/lib/slash-commands", () => ({
  filterSlashCommands: () => [{ type: "section", label: "Section", keywords: ["section"] }],
}))

vi.mock("@phosphor-icons/react", () => ({
  TextBIcon: () => <span data-testid="icon-bold" />,
  TextItalicIcon: () => <span data-testid="icon-italic" />,
  TextUnderlineIcon: () => <span data-testid="icon-underline" />,
  CodeIcon: () => <span data-testid="icon-code" />,
  ListIcon: () => <span data-testid="icon-list" />,
  ListNumbersIcon: () => <span data-testid="icon-list-numbers" />,
  TextHOneIcon: () => <span data-testid="icon-h1" />,
  TextHTwoIcon: () => <span data-testid="icon-h2" />,
  TextHThreeIcon: () => <span data-testid="icon-h3" />,
  LinkIcon: () => <span data-testid="icon-link" />,
  NotePencilIcon: () => <span data-testid="icon-note-pencil" />,
}))

import { RichTextEditor } from "./rich-text-editor"
import { useEditor } from "@tiptap/react"
import { SlashCommandProvider } from "./slash-command-context"

describe("RichTextEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useEditor).mockReturnValue(createMockEditor() as any)
  })

  it("renders without crashing", () => {
    render(<RichTextEditor value="" onChange={vi.fn()} />)
    expect(screen.getByTestId("editor-content")).toBeInTheDocument()
  })

  it("renders menu bar with toolbar buttons", () => {
    render(<RichTextEditor value="" onChange={vi.fn()} />)
    const buttons = screen.getAllByRole("button")
    expect(buttons.length).toBeGreaterThan(10)
  })

  it("updates content when value changes", () => {
    const { rerender } = render(<RichTextEditor value="initial" onChange={vi.fn()} />)
    rerender(<RichTextEditor value="updated" onChange={vi.fn()} />)
    expect(mockSetContent).toHaveBeenCalled()
  })

  it("calls onChange when content changes via editor update", () => {
    const onChange = vi.fn()
    render(<RichTextEditor value="hello" onChange={onChange} />)
    const onUpdate = vi.mocked(useEditor).mock.calls[0][0]?.onUpdate
    if (onUpdate) {
      onUpdate({ editor: createMockEditor() as any, transaction: {} as any, appendedTransactions: [] })
    }
    expect(onChange).toHaveBeenCalled()
  })

  it("does not reset editor content when value equals the value it emitted", () => {
    const onChange = vi.fn()
    const { rerender } = render(<RichTextEditor value="hello" onChange={onChange} />)
    const onUpdate = vi.mocked(useEditor).mock.calls[0][0]?.onUpdate
    if (onUpdate) {
      onUpdate({ editor: createMockEditor() as any, transaction: {} as any, appendedTransactions: [] })
    }
    mockSetContent.mockClear()
    rerender(<RichTextEditor value="hello" onChange={onChange} />)
    expect(mockSetContent).not.toHaveBeenCalled()
  })

  it("syncs external value changes even after the editor emitted its own value", () => {
    const onChange = vi.fn()
    const { rerender } = render(<RichTextEditor value="hello" onChange={onChange} />)
    const onUpdate = vi.mocked(useEditor).mock.calls[0][0]?.onUpdate
    if (onUpdate) {
      onUpdate({ editor: createMockEditor() as any, transaction: {} as any, appendedTransactions: [] })
    }
    rerender(<RichTextEditor value="external-update" onChange={onChange} />)
    expect(mockSetContent).toHaveBeenCalled()
  })

  it("renders with custom placeholder", () => {
    render(<RichTextEditor value="" onChange={vi.fn()} placeholder="Custom placeholder" />)
    expect(screen.getByTestId("editor-content")).toBeInTheDocument()
  })

  it("focuses editor on click outside ProseMirror", () => {
    render(<RichTextEditor value="" onChange={vi.fn()} />)
    const container = screen.getByTestId("editor-content").parentElement!
    container.click()
    expect(mockFocus).toHaveBeenCalledWith("end")
  })

  it("focuses editor on Enter key when on container", () => {
    render(<RichTextEditor value="" onChange={vi.fn()} />)
    const container = screen.getByTestId("editor-content").parentElement!
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    container.dispatchEvent(event)
    expect(mockFocus).toHaveBeenCalledWith("end")
  })

  it("shows active state for toolbar buttons", () => {
    mockIsActive.mockReturnValue(true)
    render(<RichTextEditor value="" onChange={vi.fn()} />)
    expect(screen.getByTitle("Bold")).toBeInTheDocument()
    expect(screen.getByTitle("Italic")).toBeInTheDocument()
  })

  it("opens slash commands only in an empty text block and inserts the selected block", () => {
    const insertBlock = vi.fn(() => true)
    render(
      <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const view = createMockView()

    act(() => {
      expect(options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "/" }))).toBe(true)
    })
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument()
    expect(view.state.tr.insertText).toHaveBeenCalledWith("/", 1, 1)

    fireEvent.click(screen.getByTestId("slash-menu"))
    expect(view.state.tr.delete).toHaveBeenCalledWith(1, 2)
    expect(insertBlock).toHaveBeenCalledWith("section")
  })

  it("does not open slash commands in a non-empty paragraph", () => {
    render(
      <SlashCommandProvider actions={{ insertBlock: vi.fn(() => true), canInsertBlock: () => true }}>
        <RichTextEditor value="existing" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const view = createMockView()
    view.state.selection.$from.parent.textContent = "existing"

    act(() => {
      expect(options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "/" }))).toBe(false)
    })
    expect(screen.queryByTestId("slash-menu")).not.toBeInTheDocument()
  })

  it("supports virtual-keyboard text input and closes when the query becomes invalid", () => {
    render(
      <SlashCommandProvider actions={{ insertBlock: vi.fn(() => true), canInsertBlock: () => true }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const editor = vi.mocked(useEditor).mock.results.at(-1)?.value as ReturnType<typeof createMockEditor>
    const view = editor.view

    act(() => {
      expect(options?.editorProps?.handleTextInput?.(view as any, 1, 1, "/", () => view.state.tr as any)).toBe(true)
    })
    expect(screen.getByTestId("slash-menu")).toHaveTextContent("Insert")

    view.state.selection.from = 7
    view.state.selection.to = 7
    view.state.doc.textBetween.mockReturnValue("/section")
    act(() => {
      ;(options?.onSelectionUpdate as any)?.({ editor })
    })
    expect(screen.getByTestId("slash-menu")).toHaveTextContent("Insert section")

    view.state.doc.textBetween.mockReturnValue("/section name")
    act(() => {
      ;(options?.onSelectionUpdate as any)?.({ editor })
    })
    expect(screen.queryByTestId("slash-menu")).not.toBeInTheDocument()
  })

  it("closes on Escape without executing or deleting the query", () => {
    const insertBlock = vi.fn(() => true)
    render(
      <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const view = createMockView()
    act(() => {
      options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "/" }))
    })

    act(() => {
      expect(options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "Escape" }))).toBe(true)
    })
    expect(screen.queryByTestId("slash-menu")).not.toBeInTheDocument()
    expect(view.state.tr.delete).not.toHaveBeenCalled()
    expect(insertBlock).not.toHaveBeenCalled()
  })

  it("restores the exact query when insertion fails after the menu opened", () => {
    const insertBlock = vi.fn(() => false)
    render(
      <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const editor = vi.mocked(useEditor).mock.results.at(-1)?.value as ReturnType<typeof createMockEditor>
    const view = editor.view
    act(() => {
      options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "/" }))
      view.state.selection.from = 8
      view.state.selection.to = 8
      view.state.doc.textBetween.mockReturnValue("/section")
      ;(options?.onSelectionUpdate as any)?.({ editor })
    })

    fireEvent.click(screen.getByTestId("slash-menu"))

    expect(view.state.tr.delete).toHaveBeenCalledWith(1, 8)
    expect(view.state.tr.insertText).toHaveBeenLastCalledWith("/section", 1, 1)
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument()
  })

  it("exposes an open menu even when every command is disabled", () => {
    render(
      <SlashCommandProvider actions={{ insertBlock: vi.fn(() => false), canInsertBlock: () => false }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const editor = vi.mocked(useEditor).mock.results.at(-1)?.value as ReturnType<typeof createMockEditor>
    act(() => {
      options?.editorProps?.handleKeyDown?.(editor.view as any, new KeyboardEvent("keydown", { key: "/" }))
    })

    expect(editor.view.dom).toHaveAttribute("aria-controls", "slash-command-list")
    expect(editor.view.dom).toHaveAttribute("aria-expanded", "true")
    expect(editor.view.dom).not.toHaveAttribute("aria-activedescendant")
  })

  it("does not cancel the undo transaction during synchronous selection updates on insert", () => {
    const beginTransaction = vi.fn()
    const cancelTransaction = vi.fn()
    const insertBlock = vi.fn(() => true)
    render(
      <SlashCommandProvider actions={{ insertBlock, canInsertBlock: () => true, beginTransaction, cancelTransaction }}>
        <RichTextEditor value="" onChange={vi.fn()} />
      </SlashCommandProvider>,
    )
    const options = vi.mocked(useEditor).mock.calls.at(-1)?.[0]
    const editor = vi.mocked(useEditor).mock.results.at(-1)?.value as ReturnType<typeof createMockEditor>
    const view = editor.view
    view.dispatch.mockImplementation(() => {
      ;(options?.onSelectionUpdate as any)?.({ editor })
    })

    act(() => {
      options?.editorProps?.handleKeyDown?.(view as any, new KeyboardEvent("keydown", { key: "/" }))
    })
    fireEvent.click(screen.getByTestId("slash-menu"))

    expect(beginTransaction).toHaveBeenCalledTimes(1)
    expect(insertBlock).toHaveBeenCalledWith("section")
    expect(cancelTransaction).not.toHaveBeenCalled()
  })
})

describe("markdownToHtml", () => {
  it("converts markdown to HTML", async () => {
    const { markdownToHtml } = await import("./rich-text-editor")
    const html = markdownToHtml("# Hello\nWorld")
    expect(html).toContain("<h1")
    expect(html).toContain("Hello")
  })

  it("handles empty input", async () => {
    const { markdownToHtml } = await import("./rich-text-editor")
    expect(markdownToHtml("")).toBe("")
  })

  it("wraps dynamic variables in span", async () => {
    const { markdownToHtml } = await import("./rich-text-editor")
    const html = markdownToHtml("Hello {{name}}")
    expect(html).toContain('data-dynamic-variable')
    expect(html).toContain("{{name}}")
  })

  it("handles malformed markdown gracefully", async () => {
    const { markdownToHtml } = await import("./rich-text-editor")
    const html = markdownToHtml("<![CDATA[test]]")
    expect(html).toBeTruthy()
  })
})

describe("htmlToMarkdown", () => {
  it("converts HTML to markdown", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<h1>Hello</h1><p>World</p>")
    expect(md).toContain("# Hello")
    expect(md).toContain("World")
  })

  it("handles empty input", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    expect(htmlToMarkdown("")).toBe("")
  })

  it("handles strikethrough elements", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<p><s>deleted</s></p>")
    expect(md).toContain("~~deleted~~")
  })

  it("handles underline elements", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<p><u>underlined</u></p>")
    expect(md).toContain("<u>underlined</u>")
  })

  it("preserves superscript elements", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<p>E = mc<sup>2</sup></p>")
    expect(md).toContain("<sup>2</sup>")
  })

  it("preserves subscript elements", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<p>H<sub>2</sub>O</p>")
    expect(md).toContain("<sub>2</sub>")
  })

  it("preserves highlight elements", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<p><mark>key point</mark></p>")
    expect(md).toContain("<mark>key point</mark>")
  })

  it("preserves color spans", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown('<p><span style="color: #ff0000">red</span></p>')
    expect(md).toContain('<span style="color: #ff0000">red</span>')
  })

  it("does not preserve spans with only background-color", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown('<p><span style="background-color: rgb(0, 0, 0)">bg</span></p>')
    expect(md).not.toContain("<span style=")
  })

  it("preserves nested color and highlight marks", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown('<p><span style="color: #00ff00"><mark>green highlight</mark></span></p>')
    expect(md).toContain('<span style="color: #00ff00"><mark>green highlight</mark></span>')
  })

  it("cleans up leading newline in code blocks", async () => {
    const { htmlToMarkdown } = await import("./rich-text-editor")
    const md = htmlToMarkdown("<pre><code>\nconsole.log(1)\n</code></pre>")
    expect(md).not.toContain("```\n\n")
  })
})

describe("markdown-html roundtrip", () => {
  it("preserves basic text", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "Hello world"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md.trim()).toBe(original)
  })

  it("preserves bold text", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "**bold** text"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toContain("**bold**")
  })

  it("preserves italic text", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "*italic* text"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toContain("*italic*")
  })

  it("preserves headings", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "# Heading 1\n## Heading 2"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toContain("# Heading 1")
    expect(md).toContain("## Heading 2")
  })

  it("preserves unordered lists", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "- item 1\n- item 2\n- item 3"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toMatch(/item 1/)
    expect(md).toMatch(/item 2/)
    expect(md).toMatch(/item 3/)
  })

  it("preserves ordered lists", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "1. first\n2. second"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toMatch(/first/)
    expect(md).toMatch(/second/)
  })

  it("preserves inline code", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const original = "Inline `code` here"
    const html = markdownToHtml(original)
    const md = htmlToMarkdown(html)
    expect(md).toContain("`code`")
  })

  it("preserves superscript through the roundtrip", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const html = markdownToHtml("E = mc<sup>2</sup>")
    const md = htmlToMarkdown(html)
    expect(md).toContain("<sup>2</sup>")
  })

  it("preserves subscript through the roundtrip", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const html = markdownToHtml("H<sub>2</sub>O")
    const md = htmlToMarkdown(html)
    expect(md).toContain("<sub>2</sub>")
  })

  it("preserves highlight through the roundtrip", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const html = markdownToHtml("<mark>key point</mark>")
    const md = htmlToMarkdown(html)
    expect(md).toContain("<mark>key point</mark>")
  })

  it("preserves color through the roundtrip", async () => {
    const { markdownToHtml, htmlToMarkdown } = await import("./rich-text-editor")
    const html = markdownToHtml('<span style="color: #ff0000">red</span>')
    const md = htmlToMarkdown(html)
    expect(md).toContain('<span style="color: #ff0000">red</span>')
  })
})
