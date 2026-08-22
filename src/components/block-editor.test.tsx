import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { ALL_BLOCK_TYPES, TEXT_FONT_BLOCK_TYPES, type Block } from "@/types/block"
import { useUploadStore } from "@/lib/upload-store"
import { compileEquationPreview } from "@/lib/typst"
import { renderMermaid } from "@/lib/mermaid"
import { validateImageFile, validateChartData } from "@/lib/validation"
import { toast } from "sonner"

vi.mock("@/lib/mermaid", () => ({
  renderMermaid: vi.fn(),
}))

const { mockSetStrokes, mockNextId } = vi.hoisted(() => ({
  mockSetStrokes: vi.fn(),
  mockNextId: vi.fn(() => 1),
}))

// Faithful Draw mock: like the real component it holds strokes in internal
// state, fires onChange on mount (with the exact initialStrokes reference)
// and after every internal change, and exposes setStrokes that commits and
// echoes back through onChange. Tests asserting echo suppression only pass if
// the real guard logic is sound.
vi.mock("drawesome", () => {
  const React = require("react")
  return {
    Draw: React.forwardRef(({ initialStrokes, onChange, ...rest }: any, ref: any) => {
      const [strokes, setStrokes] = React.useState(initialStrokes ?? [])
      React.useEffect(() => {
        onChange?.(strokes)
      }, [strokes])
      React.useImperativeHandle(ref, () => ({
        setStrokes: (next: unknown[]) => {
          mockSetStrokes(next)
          setStrokes(next)
        },
      }), [])
      return React.createElement("button", {
        "data-testid": "draw-canvas",
        "data-board": JSON.stringify(rest.board),
        "data-controls": JSON.stringify(rest.controls),
        "data-shortcuts": String(rest.shortcuts),
        "data-background": rest.background,
        "data-theme": rest.theme,
        "data-tooltips": String(rest.tooltips),
        "data-settings": rest.settings,
        "data-swatches": Array.isArray(rest.swatches) ? rest.swatches.join(",") : null,
        onClick: () => {
          const next = [...strokes, { id: 99, pen: "pen", color: "#111111", size: 6, opacity: 1, points: [[0, 0, 0.5], [1, 1, 0.5]] }]
          setStrokes(next)
        },
      })
    }),
    nextId: mockNextId,
    toSvg: vi.fn(),
    toPng: vi.fn(),
    SWATCHES_COMPACT: ["#111111", "#888888", "#ff0000"],
  }
})

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "user1" }, effectiveUserId: "user1" }),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/ocr", () => ({
  enrichImageBlock: vi.fn(),
}))

vi.mock("@/lib/validation", () => ({
  validateImageFile: vi.fn(() => null),
  validateChartData: vi.fn(() => null),
}))

vi.mock("@/lib/typst", () => ({
  compileEquationPreview: vi.fn(),
}))

vi.mock("@/lib/code-runners", () => ({
  getRunner: vi.fn(),
  previewCommand: vi.fn(() => null),
  slugifyFileName: vi.fn((value: string) => value),
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => false,
  isMacOS: () => false,
}))

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (path: string) => path,
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock("prismjs", () => ({
  default: {
    languages: {},
    highlight: (code: string) => code,
    tokenize: () => [],
  },
  languages: {},
  highlight: (code: string) => code,
  tokenize: () => [],
}))

vi.mock("prismjs/themes/prism.css", () => ({}))

vi.mock("prismjs/components/prism-python", () => ({}))
vi.mock("prismjs/components/prism-javascript", () => ({}))
vi.mock("prismjs/components/prism-typescript", () => ({}))
vi.mock("prismjs/components/prism-java", () => ({}))
vi.mock("prismjs/components/prism-c", () => ({}))
vi.mock("prismjs/components/prism-cpp", () => ({}))
vi.mock("prismjs/components/prism-csharp", () => ({}))
vi.mock("prismjs/components/prism-go", () => ({}))
vi.mock("prismjs/components/prism-rust", () => ({}))
vi.mock("prismjs/components/prism-bash", () => ({}))
vi.mock("prismjs/components/prism-sql", () => ({}))
vi.mock("prismjs/components/prism-json", () => ({}))
vi.mock("prismjs/components/prism-yaml", () => ({}))
vi.mock("prismjs/components/prism-markdown", () => ({}))
vi.mock("react-simple-code-editor", () => ({
  default: ({ value, onValueChange, ...props }: any) => (
    <textarea data-testid="code-editor" value={value} onChange={(e) => onValueChange(e.target.value)} {...props} />
  ),
}))

vi.mock("react-markdown", () => ({
  default: ({ children }: any) => <div data-testid="markdown">{children}</div>,
}))

vi.mock("remark-gfm", () => ({
  default: () => {},
}))

const { mockMutateAsync } = vi.hoisted(() => ({
  mockMutateAsync: vi.fn(),
}))

vi.mock("@/hooks/use-draft-image-upload", () => ({
  useDraftImageUpload: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
  useBatchImageUpload: () => ({
    uploadBatch: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("react-image-crop", () => ({
  default: ({ children }: any) => <div data-testid="image-crop">{children}</div>,
}))

vi.mock("react-image-crop/dist/ReactCrop.css", () => ({}))

vi.mock("chart.js", () => ({
  Chart: { register: vi.fn() },
  CategoryScale: vi.fn(),
  LinearScale: vi.fn(),
  BarController: vi.fn(),
  BarElement: vi.fn(),
  Title: vi.fn(),
  Tooltip: vi.fn(),
  Legend: vi.fn(),
}))

vi.mock("react-pdf", () => ({
  Document: ({ children }: any) => <div data-testid="pdf-document">{children}</div>,
  Page: () => <div data-testid="pdf-page" />,
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("@iconify/react", () => ({
  Icon: ({ icon }: any) => <svg data-testid={`icon-${icon}`} />,
}))

vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@phosphor-icons/react")>()
  return { ...actual }
})

vi.mock("@/components/ui/field", () => ({
  Field: ({ children }: any) => <div data-testid="field">{children}</div>,
  FieldGroup: ({ children }: any) => <div data-testid="field-group">{children}</div>,
  FieldLabel: ({ children }: any) => <label>{children}</label>,
  FieldContent: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/input", () => ({
  Input: (props: any) => <input {...props} />,
}))

vi.mock("@/components/ui/input-borderless", () => ({
  InputBorderless: (props: any) => <input {...props} />,
}))

vi.mock("@/components/ui/textarea-borderless", () => ({
  TextareaBorderless: (props: any) => <textarea {...props} />,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}))

vi.mock("@/components/ui/slider", () => ({
  Slider: (props: any) => <input type="range" {...props} />,
}))

vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <div>
      <input data-testid="select" value={value ?? ""} onChange={(e) => onValueChange?.(e.target.value)} />
      {children}
    </div>
  ),
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectGroup: ({ children }: any) => <div>{children}</div>,
  SelectLabel: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children, value }: any) => <div data-value={value}>{children}</div>,
  SelectTrigger: ({ children }: any) => <button>{children}</button>,
  SelectValue: ({ placeholder }: any) => <span>{placeholder}</span>,
}))

vi.mock("@/components/ui/color-picker", () => ({
  ColorPicker: ({ value, onChange }: any) => <input type="color" value={value || "#000000"} onChange={(e) => onChange(e.target.value)} data-testid="color-picker" />,
}))

vi.mock("@/components/markdown-editor", () => ({
  MarkdownEditor: ({ value, onChange, enableSlashCommands }: any) => <textarea data-testid="markdown-editor" data-slash-enabled={String(Boolean(enableSlashCommands))} value={value} onChange={(e) => onChange(e.target.value)} />,
}))

import { BlockEditor } from "./block-editor"

function makeBlock(type: Block["type"], overrides: Record<string, unknown> = {}): Block {
  return { id: "test-id", type, data: {}, ...overrides } as unknown as Block
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === text)
  if (!btn) throw new Error(`No button with text "${text}"`)
  return btn
}

describe("BlockEditor", () => {
  const onUpdate = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("renders section editor for section block", () => {
    render(<BlockEditor block={makeBlock("section", { data: { heading: "Test", content: "Content" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("Test")).toBeInTheDocument()
  })

  it("enables slash commands only for document-body Markdown fields", () => {
    const slashProps = { onInsertBlock: () => true, canInsertBlock: () => true }
    const { rerender } = render(<BlockEditor block={makeBlock("section", { data: { heading: "Test", content: "" } } as any)} onUpdate={onUpdate} {...slashProps} />)
    expect(screen.getByTestId("markdown-editor")).toHaveAttribute("data-slash-enabled", "true")

    rerender(<BlockEditor block={makeBlock("appendix", { data: { title: "Appendix", content: "" } } as any)} onUpdate={onUpdate} {...slashProps} />)
    expect(screen.getByTestId("markdown-editor")).toHaveAttribute("data-slash-enabled", "true")

    rerender(<BlockEditor block={makeBlock("problem", { data: { number: 1, question: "", solution: "" } } as any)} onUpdate={onUpdate} {...slashProps} />)
    expect(screen.getAllByTestId("markdown-editor").every((editor) => editor.getAttribute("data-slash-enabled") === "false")).toBe(true)
  })

  it("renders code editor for code block", () => {
    render(<BlockEditor block={makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByTestId("code-editor")).toBeInTheDocument()
  })

  it("shows code-specific AI presets for a code block", () => {
    render(<BlockEditor block={makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByText("Optimize")).toBeInTheDocument()
    expect(screen.getByText("Simplify")).toBeInTheDocument()
    expect(screen.getByText("Add Comments")).toBeInTheDocument()
    expect(screen.getByText("Remove Comments")).toBeInTheDocument()
    expect(screen.queryByText("Fix Grammar")).toBeNull()
    expect(screen.queryByText("Make Formal")).toBeNull()
  })

  it("debounces code block updates and merges rapid typing", async () => {
    vi.useFakeTimers()
    const onUpdate = vi.fn()
    render(<BlockEditor block={makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)} onUpdate={onUpdate} />)

    const textarea = screen.getByTestId("code-editor")
    fireEvent.change(textarea, { target: { value: "print(2)" } })
    fireEvent.change(textarea, { target: { value: "print(23)" } })
    act(() => { vi.advanceTimersByTime(199) })
    expect(onUpdate).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(1) })
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenCalledWith("test-id", { code: "print(23)" })
    vi.useRealTimers()
  })

  it("flushes a pending code edit when its editor unmounts", () => {
    vi.useFakeTimers()
    const onUpdate = vi.fn()
    const { unmount } = render(<BlockEditor block={makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)} onUpdate={onUpdate} />)

    fireEvent.change(screen.getByTestId("code-editor"), { target: { value: "print(2)" } })
    unmount()

    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenCalledWith("test-id", { code: "print(2)" })
    vi.useRealTimers()
  })

  it("reflects external code changes (undo/restore) immediately", async () => {
    const onUpdate = vi.fn()
    const block = makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)
    const { rerender } = render(<BlockEditor block={block} onUpdate={onUpdate} />)
    expect(screen.getByTestId("code-editor")).toHaveValue("print(1)")

    rerender(<BlockEditor block={{ ...block, data: { language: "python", code: "print(999)" } }} onUpdate={onUpdate} />)
    await act(async () => {})
    expect(screen.getByTestId("code-editor")).toHaveValue("print(999)")
  })

  it("drops a pending debounced edit when an external code change arrives", async () => {
    vi.useFakeTimers()
    const onUpdate = vi.fn()
    const block = makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)
    const { rerender } = render(<BlockEditor block={block} onUpdate={onUpdate} />)

    fireEvent.change(screen.getByTestId("code-editor"), { target: { value: "print(2)" } })
    rerender(<BlockEditor block={{ ...block, data: { language: "python", code: "print(9)" } }} onUpdate={onUpdate} />)
    act(() => { vi.advanceTimersByTime(500) })

    expect(onUpdate).not.toHaveBeenCalled()
    expect(screen.getByTestId("code-editor")).toHaveValue("print(9)")
    vi.useRealTimers()
  })

  it("renders image editor for image block", () => {
    render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByText(/click or drag/i)).toBeInTheDocument()
  })

  describe("image crop availability", () => {
    function renderImage(data: Record<string, unknown>) {
      return render(<BlockEditor block={makeBlock("image", { data } as any)} onUpdate={onUpdate} />)
    }

    it("shows crop button for local raster file", () => {
      renderImage({ file: new File(["data"], "photo.jpeg", { type: "image/jpeg" }), preview: "blob:mock", caption: "", width: "100%" })
      expect(screen.getByLabelText("Crop image")).toBeInTheDocument()
    })

    it("shows crop button for uploaded image with persisted contentType", () => {
      renderImage({ file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", contentType: "image/jpeg", caption: "", width: "100%" })
      expect(screen.getByLabelText("Crop image")).toBeInTheDocument()
    })

    it("shows crop button for legacy uploaded image without contentType", () => {
      renderImage({ file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", caption: "", width: "100%" })
      expect(screen.getByLabelText("Crop image")).toBeInTheDocument()
    })

    it("enters crop mode for uploaded image", async () => {
      const user = userEvent.setup()
      renderImage({ file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", contentType: "image/jpeg", caption: "", width: "100%" })
      await user.click(screen.getByLabelText("Crop image"))
      expect(screen.getByTestId("image-crop")).toBeInTheDocument()
    })

    it("hides crop button for local GIF", () => {
      renderImage({ file: new File(["GIF89a"], "anim.gif", { type: "image/gif" }), preview: "blob:mock", caption: "", width: "100%" })
      expect(screen.queryByLabelText("Crop image")).not.toBeInTheDocument()
    })

    it("hides crop button for uploaded GIF", () => {
      renderImage({ file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", contentType: "image/gif", caption: "", width: "100%" })
      expect(screen.queryByLabelText("Crop image")).not.toBeInTheDocument()
    })

    it("hides crop button for local SVG", () => {
      renderImage({ file: new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }), preview: "blob:mock", caption: "", width: "100%" })
      expect(screen.queryByLabelText("Crop image")).not.toBeInTheDocument()
    })

    it("remove image clears file, preview, imageUrl, and crop", async () => {
      const user = userEvent.setup()
      renderImage({ file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", contentType: "image/jpeg", caption: "", width: "100%", crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } })
      await user.click(screen.getByLabelText("Remove image"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { file: null, preview: "", imageUrl: undefined, crop: undefined })
    })
  })

  describe("failed upload retry", () => {
    beforeEach(() => {
      useUploadStore.setState({ uploads: {} })
      mockMutateAsync.mockReset()
    })

    it("shows retry button when upload failed and local file exists", async () => {
      const user = userEvent.setup()
      const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
      useUploadStore.setState({
        uploads: {
          "test-id": { blockId: "test-id", type: "draft-image", progress: 0, status: "error", error: "boom" },
        },
      })
      render(<BlockEditor block={makeBlock("image", { data: { file, preview: "blob:mock", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByText("Upload failed")).toBeInTheDocument()
      expect(screen.getByText("boom")).toBeInTheDocument()
      await user.click(screen.getByRole("button", { name: "Retry" }))
      expect(mockMutateAsync).toHaveBeenCalledWith({ blockId: "test-id", file, draftId: "" })
    })

    it("hides retry button when upload failed without a local file", () => {
      useUploadStore.setState({
        uploads: {
          "test-id": { blockId: "test-id", type: "draft-image", progress: 0, status: "error", error: "boom" },
        },
      })
      render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "", imageUrl: "/api/uploads/abc?type=draft-image", contentType: "image/jpeg", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByText("Upload failed")).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument()
    })

    it("shows an error toast when the retry upload fails", async () => {
      const user = userEvent.setup()
      const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
      useUploadStore.setState({
        uploads: {
          "test-id": { blockId: "test-id", type: "draft-image", progress: 0, status: "error", error: "boom" },
        },
      })
      mockMutateAsync.mockRejectedValueOnce(new Error("network down"))
      render(<BlockEditor block={makeBlock("image", { data: { file, preview: "blob:mock", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      await user.click(screen.getByRole("button", { name: "Retry" }))
      expect(mockMutateAsync).toHaveBeenCalledWith({ blockId: "test-id", file, draftId: "" })
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("network down"))
    })

    it("shows progress overlay while uploading, not error state", () => {
      useUploadStore.setState({
        uploads: {
          "test-id": { blockId: "test-id", type: "draft-image", progress: 42, status: "uploading" },
        },
      })
      render(<BlockEditor block={makeBlock("image", { data: { file: new File(["data"], "photo.jpeg", { type: "image/jpeg" }), preview: "blob:mock", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByText(/Uploading 42%/)).toBeInTheDocument()
      expect(screen.queryByText("Upload failed")).not.toBeInTheDocument()
    })
  })

  it("calls onUpdate when section heading changes", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("section", { data: { heading: "Old", content: "" } } as any)} onUpdate={onUpdate} />)
    const input = screen.getByDisplayValue("Old")
    await user.clear(input)
    await user.type(input, "New Heading")
    expect(onUpdate).toHaveBeenCalled()
  })

  it("renders math editor for math block", () => {
    render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("x^2")).toBeInTheDocument()
  })

  it("shows math AI prompt bar for empty equation", () => {
    render(<BlockEditor block={makeBlock("math", { data: { equation: "" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByPlaceholderText("Describe the equation you want... e.g. quadratic formula")).toBeInTheDocument()
  })

  it("shows math AI prompt bar for existing equation", () => {
    render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByPlaceholderText("Describe how to change the equation...")).toBeInTheDocument()
  })

  it("renders table editor for table block", () => {
    render(<BlockEditor block={makeBlock("table", { data: { caption: "My Table", headers: [], rows: [["a"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("My Table")).toBeInTheDocument()
  })

  it("renders callout editor", () => {
    render(<BlockEditor block={makeBlock("callout", { data: { variant: "info", content: "Note" } } as any)} onUpdate={onUpdate} />)
    const textareas = screen.getAllByText("Note")
    expect(textareas.length).toBeGreaterThanOrEqual(1)
  })

  it("renders blockquote editor", () => {
    render(<BlockEditor block={makeBlock("blockquote", { data: { quote: "A quote", author: "Me" } } as any)} onUpdate={onUpdate} />)
    // blockquote has textarea for quote
    const textarea = screen.getByText(/a quote/i)
    expect(textarea).toBeInTheDocument()
  })

  it("renders barchart editor", () => {
    render(<BlockEditor block={makeBlock("barchart", { data: { title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }] } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("Chart")).toBeInTheDocument()
  })

  it("renders hr editor", () => {
    const { container } = render(<BlockEditor block={makeBlock("hr", { data: { variant: "line" } } as any)} onUpdate={onUpdate} />)
    // The divider itself is the always-on face; style options live in the
    // floating settings popover (rendered inline when outside BlockShell).
    expect(container.querySelector("div.h-px")).not.toBeNull()
    expect(screen.getByText("Style")).toBeInTheDocument()
  })

  it("renders pagebreak editor", () => {
    render(<BlockEditor block={makeBlock("pagebreak", { data: {} } as any)} onUpdate={onUpdate} />)
    expect(screen.getByText(/page break/i)).toBeInTheDocument()
  })

  it("renders a ref editor with a target picker when labels exist", () => {
    render(
      <BlockEditor
        block={makeBlock("ref", { data: { target: "sec:intro" } } as any)}
        onUpdate={onUpdate}
        availableLabels={[
          { label: "sec:intro", type: "section", description: "Intro" },
          { label: "fig:chart", type: "image", description: "Chart" },
        ]}
      />,
    )
    expect(screen.getByTestId("select")).toHaveValue("sec:intro")
    expect(screen.getByText("sec:intro")).toBeInTheDocument()
    expect(screen.getByText("fig:chart")).toBeInTheDocument()
    expect(screen.getByText(/Intro/)).toBeInTheDocument()
  })

  it("updates the ref target from the picker", () => {
    render(
      <BlockEditor
        block={makeBlock("ref", { data: { target: "" } } as any)}
        onUpdate={onUpdate}
        availableLabels={[{ label: "sec:intro", type: "section", description: "Intro" }]}
      />,
    )
    fireEvent.change(screen.getByTestId("select"), { target: { value: "sec:intro" } })
    expect(onUpdate).toHaveBeenCalledWith("test-id", { target: "sec:intro" })
  })

  it("uses the none sentinel as the controlled value when the target is empty", () => {
    render(
      <BlockEditor
        block={makeBlock("ref", { data: { target: "" } } as any)}
        onUpdate={onUpdate}
        availableLabels={[{ label: "sec:intro", type: "section", description: "Intro" }]}
      />,
    )
    expect(screen.getByTestId("select")).toHaveValue("\uE000no-target")
  })

  it("clears the ref target via the no-target option", () => {
    render(
      <BlockEditor
        block={makeBlock("ref", { data: { target: "sec:intro" } } as any)}
        onUpdate={onUpdate}
        availableLabels={[{ label: "sec:intro", type: "section" }]}
      />,
    )
    fireEvent.change(screen.getByTestId("select"), { target: { value: "\uE000no-target" } })
    expect(onUpdate).toHaveBeenCalledWith("test-id", { target: "" })
  })

  it("shows a not-found entry for a dangling target", () => {
    render(
      <BlockEditor
        block={makeBlock("ref", { data: { target: "sec:gone" } } as any)}
        onUpdate={onUpdate}
        availableLabels={[{ label: "sec:intro", type: "section" }]}
      />,
    )
    expect(screen.getByTestId("select")).toHaveValue("sec:gone")
    expect(screen.getByText(/label not found/)).toBeInTheDocument()
    expect(screen.getByTestId("dangling-target-warning")).toHaveTextContent(/does not exist in this document/)
  })

  it("shows a hint instead of a picker when the document has no labels", () => {
    render(<BlockEditor block={makeBlock("ref", { data: { target: "" } } as any)} onUpdate={onUpdate} availableLabels={[]} />)
    expect(screen.getByText(/No labeled blocks/)).toBeInTheDocument()
    expect(screen.queryByTestId("select")).not.toBeInTheDocument()
  })

  it("renders toc editor", () => {
    render(<BlockEditor block={makeBlock("toc", { data: {} } as any)} onUpdate={onUpdate} />)
    expect(screen.getByPlaceholderText("Table of Contents")).toBeInTheDocument()
  })

  it("renders problem editor", () => {
    render(<BlockEditor block={makeBlock("problem", { data: { question: "Q?", solution: "A." } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("Q?")).toBeInTheDocument()
    expect(screen.getByDisplayValue("A.")).toBeInTheDocument()
    // The face renders a persistent "Problem N" label row (variant previews
    // in the inline-rendered settings also mention it).
    expect(screen.getAllByText("Problem 1").some((el) => el.tagName === "P")).toBe(true)
  })

  it("renders list editor", () => {
    render(<BlockEditor block={makeBlock("list", { data: { variant: "bullet", entries: ["item1"] } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByLabelText("List item 1")).toBeInTheDocument()
  })

  it("renders nested list items with their text", () => {
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["- Parent\n  - Child"] } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("Parent")).toBeInTheDocument()
    expect(screen.getByDisplayValue("Child")).toBeInTheDocument()
  })

  it("indents a list item under the previous sibling", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["Parent", "Child"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getAllByTitle("Indent")[1])
    expect(onUpdate).toHaveBeenCalledWith("test-id", { items: ["- Parent\n  - Child"] })
  })

  it("outdents a nested list item", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["- Parent\n  - Child"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getAllByTitle("Outdent")[1])
    expect(onUpdate).toHaveBeenCalledWith("test-id", { items: ["Parent", "Child"] })
  })

  it("indents with Tab and outdents with Shift+Tab", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["Parent", "Child"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getByLabelText("List item 2"))
    await user.keyboard("{Tab}")
    expect(onUpdate).toHaveBeenLastCalledWith("test-id", { items: ["- Parent\n  - Child"] })
    await user.keyboard("{Shift>}{Tab}{/Shift}")
    expect(onUpdate).toHaveBeenLastCalledWith("test-id", { items: ["Parent", "Child"] })
  })

  it("removes an item and promotes its children", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["- Parent\n  - Child"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getAllByTitle("Remove item")[0])
    expect(onUpdate).toHaveBeenCalledWith("test-id", { items: ["Child"] })
  })

  it("adds a new top-level item", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["Parent"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getByRole("button", { name: /add item/i }))
    expect(onUpdate).toHaveBeenCalledWith("test-id", { items: ["Parent", ""] })
  })

  it("inserts a sibling item on Enter", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["One", "Two"] } } as any)} onUpdate={onUpdate} />)
    await user.type(screen.getByLabelText("List item 1"), "{Enter}")
    expect(onUpdate).toHaveBeenCalledWith("test-id", { items: ["One", "", "Two"] })
  })

  it("rewrites item markers when toggling between bullet and numbered", async () => {
    const user = userEvent.setup()
    render(<BlockEditor block={makeBlock("list", { data: { ordered: false, items: ["- Parent\n  - Child"] } } as any)} onUpdate={onUpdate} />)
    await user.click(screen.getByRole("button", { name: /numbered/i }))
    expect(onUpdate).toHaveBeenCalledWith("test-id", { ordered: true, items: ["+ Parent\n  + Child"] })
  })

  it("renders contact editor", () => {
    render(<BlockEditor block={makeBlock("contact", { data: { name: "John", email: "j@t.com" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("John")).toBeInTheDocument()
    expect(screen.getByDisplayValue("j@t.com")).toBeInTheDocument()
  })

  it("renders bibliography editor", () => {
    render(<BlockEditor block={makeBlock("bibliography", { data: { title: "References", entries: [{ key: "ref1", author: "Author", title: "Title", year: 2024 }] } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByDisplayValue("References")).toBeInTheDocument()
    expect(screen.getByDisplayValue("ref1")).toBeInTheDocument()
  })

  it("generates a non-colliding key when adding a bibliography entry", async () => {
    const user = userEvent.setup()
    render(
      <BlockEditor
        block={makeBlock("bibliography", { data: { entries: [{ key: "ref1" }, { key: "ref3" }] } } as any)}
        onUpdate={onUpdate}
      />,
    )
    await user.click(screen.getByRole("button", { name: /add entry/i }))
    const lastCall = onUpdate.mock.calls[onUpdate.mock.calls.length - 1]
    const entries = lastCall[1].entries
    expect(entries[2].key).toBe("ref4")
  })

  it("flags duplicate bibliography keys with a hint", () => {
    render(
      <BlockEditor
        block={makeBlock("bibliography", { data: { entries: [{ key: "k1", author: "A", title: "T", year: 2024 }, { key: "k1", author: "B", title: "U", year: 2025 }] } } as any)}
        onUpdate={onUpdate}
      />,
    )
    const hints = screen.getAllByTestId("duplicate-key-hint")
    expect(hints).toHaveLength(2)
    expect(hints[0]).toHaveTextContent("k1-2")
  })

  it("does not flag unique bibliography keys", () => {
    render(
      <BlockEditor
        block={makeBlock("bibliography", { data: { entries: [{ key: "k1", author: "A", title: "T", year: 2024 }, { key: "k2", author: "B", title: "U", year: 2025 }] } } as any)}
        onUpdate={onUpdate}
      />,
    )
    expect(screen.queryAllByTestId("duplicate-key-hint")).toHaveLength(0)
  })

  it("renders appendix editor", () => {
    render(<BlockEditor block={makeBlock("appendix", { data: { content: "Appendix content" } } as any)} onUpdate={onUpdate} />)
    expect(screen.getByText("Appendix content")).toBeInTheDocument()
  })

  describe("math editor updates", () => {
    it("calls onUpdate when the equation changes", () => {
      render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByDisplayValue("x^2"), { target: { value: "x^2 + 1" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { equation: "x^2 + 1" })
    })

    it("calls onUpdate when the display mode changes", () => {
      render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2", isBlock: true } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "inline" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { isBlock: false })
    })

    it("calls onUpdate when the caption changes", () => {
      render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2", caption: "" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText("Equation caption (optional)"), { target: { value: "Euler" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { caption: "Euler" })
    })

    it("shows an invalid-equation error when the preview compile fails", async () => {
      vi.useFakeTimers()
      try {
        vi.mocked(compileEquationPreview).mockRejectedValueOnce(new Error("syntax error near 'x'"))
        render(<BlockEditor block={makeBlock("math", { data: { equation: "x^2 +" } } as any)} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(600) })
        expect(screen.getByText("syntax error near 'x'")).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })

    it("clears the preview error when the equation becomes empty", async () => {
      vi.useFakeTimers()
      try {
        vi.mocked(compileEquationPreview).mockRejectedValueOnce(new Error("boom"))
        const block = makeBlock("math", { data: { equation: "x^2 +" } } as any)
        const { rerender } = render(<BlockEditor block={block} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(600) })
        expect(screen.getByText("boom")).toBeInTheDocument()

        rerender(<BlockEditor block={{ ...block, data: { equation: "" } } as any} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(600) })
        expect(screen.queryByText("boom")).not.toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe("table editor updates", () => {
    const tableData = { caption: "", headers: ["A", "B"], rows: [["1", "2"]], variant: "default" }

    it("calls onUpdate with the new headers when a header cell changes", () => {
      render(<BlockEditor block={makeBlock("table", { data: tableData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByDisplayValue("A"), { target: { value: "Alpha" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { headers: ["Alpha", "B"] })
    })

    it("calls onUpdate with the new rows when a body cell changes", () => {
      render(<BlockEditor block={makeBlock("table", { data: tableData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByDisplayValue("1"), { target: { value: "10" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { rows: [["10", "2"]] })
    })

    it("adds a column via the + button", () => {
      render(<BlockEditor block={makeBlock("table", { data: tableData } as any)} onUpdate={onUpdate} />)
      fireEvent.click(screen.getAllByRole("button", { name: "+" })[0])
      expect(onUpdate).toHaveBeenCalledWith("test-id", { headers: ["A", "B", ""] })
    })

    it("removes a column and its values", () => {
      render(<BlockEditor block={makeBlock("table", { data: tableData } as any)} onUpdate={onUpdate} />)
      fireEvent.click(screen.getAllByRole("button", { name: "×" })[0])
      expect(onUpdate).toHaveBeenCalledWith("test-id", { headers: ["B"], rows: [["2"]] })
    })

    it("adds a row with empty cells", () => {
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(screen.getAllByRole("button", { name: "+" })[1])
      expect(onUpdate).toHaveBeenCalledWith("test-id", { rows: [[""]] })
    })

    it("removes a row", () => {
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"], ["2"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(screen.getAllByRole("button", { name: "×" })[1])
      expect(onUpdate).toHaveBeenCalledWith("test-id", { rows: [["2"]] })
    })
  })

  describe("image editor updates", () => {
    it("does not revoke a preview when the selected editor unmounts", () => {
      const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
      const { unmount } = render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "blob:selection-preview", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)

      unmount()

      expect(revoke).not.toHaveBeenCalled()
      revoke.mockRestore()
    })

    it("calls onUpdate with the caption when the caption changes", () => {
      render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText("Image caption"), { target: { value: "Fig 1" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { caption: "Fig 1" })
    })

    it("calls onUpdate with the label when the cross-ref label changes", () => {
      render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "", caption: "", label: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText("fig:my-image"), { target: { value: "fig:diagram" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { label: "fig:diagram" })
    })

    it("shows a validation error for an invalid file and does not upload", () => {
      vi.mocked(validateImageFile).mockReturnValueOnce("File too large")
      const { container } = render(<BlockEditor block={makeBlock("image", { data: { file: null, preview: "", caption: "", width: "100%" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "big.png", { type: "image/png" })] } })
      expect(screen.getByText("File too large")).toBeInTheDocument()
      expect(onUpdate).not.toHaveBeenCalled()
      expect(mockMutateAsync).not.toHaveBeenCalled()
    })
  })

  describe("barchart editor updates", () => {
    const chartData = {
      title: "",
      caption: "",
      labels: ["A", "B"],
      datasets: [{ label: "S1", data: [1, 2] }],
    }

    it("calls onUpdate when a label changes", () => {
      render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByDisplayValue("A"), { target: { value: "Q1" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { labels: ["Q1", "B"] })
    })

    it("calls onUpdate when a data value changes", () => {
      const { container } = render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(container.querySelector('td input[type="number"]')!, { target: { value: "42" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { datasets: [{ label: "S1", data: [42, 2] }] })
    })

    it("ignores non-numeric data values", () => {
      const { container } = render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(container.querySelector('td input[type="number"]')!, { target: { value: "abc" } })
      expect(onUpdate).not.toHaveBeenCalled()
    })

    it("calls onUpdate when the series name changes", () => {
      render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByDisplayValue("S1"), { target: { value: "Revenue" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { datasets: [{ label: "Revenue", data: [1, 2] }] })
    })

    it("adds a label with a zero value in every series", () => {
      const { container } = render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(container, "Label"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", {
        labels: ["A", "B", "Item 3"],
        datasets: [{ label: "S1", data: [1, 2, 0] }],
      })
    })

    it("adds a series with zeroed data and default colors", () => {
      const { container } = render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(container, "Series"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", {
        datasets: [{ label: "S1", data: [1, 2] }, { label: "Series 2", data: [0, 0] }],
        colors: ["#3B82F6", "#EF4444"],
      })
    })

    it("removes a label and its values", () => {
      const { container } = render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
      fireEvent.click(container.querySelector("thead button")!)
      expect(onUpdate).toHaveBeenCalledWith("test-id", {
        labels: ["B"],
        datasets: [{ label: "S1", data: [2] }],
      })
    })

    it("loads sample data via the Sample button", () => {
      render(<BlockEditor block={makeBlock("barchart", { data: { title: "", caption: "", labels: [], datasets: [] } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(screen.getByRole("button", { name: /sample/i }))
      expect(onUpdate).toHaveBeenCalledWith("test-id", expect.objectContaining({
        labels: ["Jan", "Feb", "Mar", "Apr"],
        datasets: [{ label: "Sales", data: [30, 45, 25, 60] }],
      }))
    })

    it("shows a validation error when the chart data is invalid", async () => {
      vi.mocked(validateChartData).mockReturnValue("Labels and datasets must match")
      try {
        render(<BlockEditor block={makeBlock("barchart", { data: chartData } as any)} onUpdate={onUpdate} />)
        expect(await screen.findByText("Labels and datasets must match")).toBeInTheDocument()
      } finally {
        vi.mocked(validateChartData).mockReturnValue(null)
      }
    })

    it("clears the validation error once the data becomes valid", async () => {
      const error = "All datasets must have a label"
      const defaultImpl = vi.mocked(validateChartData).getMockImplementation()!
      const invalid = { title: "", caption: "", labels: ["A"], datasets: [{ label: "", data: [1] }] }
      const valid = { title: "", caption: "", labels: ["A"], datasets: [{ label: "S1", data: [1] }] }
      vi.mocked(validateChartData).mockImplementation((_labels, datasets) =>
        datasets.some((ds) => !ds.label.trim()) ? error : null
      )
      try {
        const { container, rerender } = render(<BlockEditor block={makeBlock("barchart", { data: invalid } as any)} onUpdate={onUpdate} />)
        expect(await screen.findByText(error)).toBeInTheDocument()
        expect(container.querySelector("canvas")).not.toBeInTheDocument()
        rerender(<BlockEditor block={makeBlock("barchart", { data: valid } as any)} onUpdate={onUpdate} />)
        await waitFor(() => expect(screen.queryByText(error)).not.toBeInTheDocument())
        await waitFor(() => expect(container.querySelector("canvas")).toBeInTheDocument())
      } finally {
        vi.mocked(validateChartData).mockImplementation(defaultImpl)
      }
    })

    it("heals agent-produced datasets that are missing their label key", () => {
      const { container } = render(
        <BlockEditor
          block={makeBlock("barchart", { data: { title: "T", caption: "", labels: ["A", "B"], datasets: [{ data: [30, 45] }] } } as any)}
          onUpdate={onUpdate}
        />,
      )
      expect(screen.getByDisplayValue("Series 1")).toBeInTheDocument()
      fireEvent.change(container.querySelector('td input[type="number"]')!, { target: { value: "42" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { datasets: [{ label: "Series 1", data: [42, 45] }] })
    })

    it("heals non-string labels and non-array data defensively", () => {
      render(
        <BlockEditor
          block={makeBlock("barchart", { data: { title: "", caption: "", labels: [1, 2], datasets: [{ label: 7, data: "nope" }] } } as any)}
          onUpdate={onUpdate}
        />,
      )
      expect(screen.getByDisplayValue("Series 1")).toBeInTheDocument()
      expect(validateChartData).toHaveBeenLastCalledWith(["1", "2"], [{ label: "Series 1", data: [] }])
    })
  })

  describe("code editor language selector", () => {
    it("calls onUpdate with the new language when the language changes", () => {
      render(<BlockEditor block={makeBlock("code", { data: { language: "python", code: "print(1)" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByTestId("select"), { target: { value: "rust" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { language: "rust" })
    })
  })

  describe("mermaid editor updates", () => {
    beforeEach(() => {
      vi.mocked(renderMermaid).mockResolvedValue({ svg: '<svg viewBox="0 0 100 50"></svg>', viewBox: { width: 100, height: 50 } })
    })

    it("renders the source textarea for a mermaid block", () => {
      render(<BlockEditor block={makeBlock("mermaid", { data: { source: "flowchart LR\nA-->B", caption: "" } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByPlaceholderText(/flowchart LR/)).toBeInTheDocument()
    })

    it("calls onUpdate when the source changes", () => {
      render(<BlockEditor block={makeBlock("mermaid", { data: { source: "flowchart LR\nA-->B", caption: "" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText(/flowchart LR/), { target: { value: "flowchart LR\nA-->C" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { source: "flowchart LR\nA-->C" })
    })

    it("calls onUpdate when the caption changes", () => {
      render(<BlockEditor block={makeBlock("mermaid", { data: { source: "x", caption: "" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText("Diagram caption (optional)"), { target: { value: "Flow" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { caption: "Flow" })
    })

    it("calls onUpdate when the theme changes", () => {
      render(<BlockEditor block={makeBlock("mermaid", { data: { source: "x", theme: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByRole("combobox", { name: "Mermaid theme" }), { target: { value: "dark" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { theme: "dark" })
    })

    it("renders the diagram preview after the debounce", async () => {
      vi.useFakeTimers()
      try {
        render(<BlockEditor block={makeBlock("mermaid", { data: { source: "flowchart LR\nA-->B", theme: "default", caption: "" } } as any)} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(500) })
        expect(vi.mocked(renderMermaid)).toHaveBeenCalledWith("flowchart LR\nA-->B", "default")
        await act(async () => { await Promise.resolve() })
        expect(document.querySelector(".svg-fit svg")).not.toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it("keeps the previous diagram on screen while a new render is pending", async () => {
      vi.useFakeTimers()
      try {
        const { rerender } = render(<BlockEditor block={makeBlock("mermaid", { data: { source: "flowchart LR\nA-->B", caption: "" } } as any)} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(500) })
        await act(async () => { await Promise.resolve() })
        expect(document.querySelector(".svg-fit svg")).not.toBeNull()
        rerender(<BlockEditor block={makeBlock("mermaid", { data: { source: "flowchart LR\nA-->C", caption: "" } } as any)} onUpdate={onUpdate} />)
        expect(document.querySelector(".svg-fit svg")).not.toBeNull()
        expect(screen.queryByText("Rendering…")).not.toBeNull()
        await act(async () => { await vi.advanceTimersByTimeAsync(500) })
        expect(vi.mocked(renderMermaid)).toHaveBeenCalledWith("flowchart LR\nA-->C", undefined)
      } finally {
        vi.useRealTimers()
      }
    })

    it("does not render when the source is empty", async () => {
      vi.useFakeTimers()
      try {
        render(<BlockEditor block={makeBlock("mermaid", { data: { source: "", caption: "" } } as any)} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(500) })
        expect(vi.mocked(renderMermaid)).not.toHaveBeenCalled()
        expect(document.querySelector(".svg-fit svg")).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it("shows a render error message", async () => {
      vi.useFakeTimers()
      try {
        vi.mocked(renderMermaid).mockRejectedValueOnce(new Error("Parse error on line 1"))
        render(<BlockEditor block={makeBlock("mermaid", { data: { source: "bad syntax", caption: "" } } as any)} onUpdate={onUpdate} />)
        await act(async () => { await vi.advanceTimersByTimeAsync(500) })
        expect(screen.getByText("Parse error on line 1")).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe("drawing editor", () => {
    const strokes = [
      { id: 1, pen: "pen", color: "#111111", size: 6, opacity: 1, points: [[0, 0, 0.5], [10, 10, 0.5]] },
    ]

    function renderDrawing(blockData: Record<string, unknown>) {
      return render(<BlockEditor block={makeBlock("drawing", { data: blockData } as any)} onUpdate={onUpdate} />)
    }

    function drawOneStroke() {
      fireEvent.click(screen.getByTestId("draw-canvas"))
    }

    function flushDrawingWrites() {
      act(() => { vi.advanceTimersByTime(200) })
    }

    it("renders the canvas with the fixed board and initial strokes", () => {
      renderDrawing({ strokes, caption: "", width: "100%" })
      const canvas = screen.getByTestId("draw-canvas")
      expect(canvas).toBeInTheDocument()
      expect(canvas.getAttribute("data-board")).toBe(JSON.stringify({ w: 800, h: 600 }))
    })

    it("opts the canvas out of the swipe-to-reveal block gesture", () => {
      // Horizontal movement on the canvas is drawing, not a swipe: the block
      // list's swipe wrapper bails on [data-no-swipe], so a stroke can never
      // slide the card (and its delete buttons) out from under the finger.
      renderDrawing({ strokes, caption: "" })
      const canvas = screen.getByTestId("draw-canvas")
      expect(canvas.closest("[data-no-swipe]")).not.toBeNull()
    })

    it("hides drawesome's internal undo/clear controls and keyboard shortcuts", () => {
      renderDrawing({ strokes, caption: "" })
      const canvas = screen.getByTestId("draw-canvas")
      expect(canvas.getAttribute("data-controls")).toBe(JSON.stringify({ undo: false, clear: false, minimize: false, custom: true }))
      expect(canvas.getAttribute("data-shortcuts")).toBe("false")
      expect(canvas.getAttribute("data-tooltips")).toBe("true")
      expect(canvas.getAttribute("data-settings")).toBe("bar")
    })

    it("renders the canvas always white regardless of the app theme", () => {
      renderDrawing({ strokes, caption: "" })
      const canvas = screen.getByTestId("draw-canvas")
      // Hex, not the "white" keyword: drawesome's brush-cursor luminance
      // check only parses hex, so a named colour would render the cursor
      // white-on-white and invisible.
      expect(canvas.getAttribute("data-background")).toBe("#ffffff")
      expect(canvas.getAttribute("data-theme")).toBe("light")
    })

    it("switches to the compact touch toolbar on mobile", () => {
      const originalMatchMedia = window.matchMedia
      Object.defineProperty(window, "matchMedia", {
        value: vi.fn().mockImplementation((query: string) => ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
        writable: true,
        configurable: true,
      })
      try {
        renderDrawing({ strokes, caption: "" })
        const canvas = screen.getByTestId("draw-canvas")
        expect(canvas.getAttribute("data-tooltips")).toBe("false")
        expect(canvas.getAttribute("data-settings")).toBe("tool")
        expect(canvas.getAttribute("data-controls")).toBe(JSON.stringify({ undo: false, clear: false, minimize: false, custom: false }))
        expect(canvas.getAttribute("data-swatches")).toBe("#111111,#888888,#ff0000")
      } finally {
        Object.defineProperty(window, "matchMedia", { value: originalMatchMedia, writable: true, configurable: true })
      }
    })

    it("does not push strokes on mount even though Draw fires onChange on mount", () => {
      // The mock fires onChange on mount with the exact initialStrokes
      // reference, like the real component. The editor must treat that as its
      // own state and write nothing to the document.
      vi.useFakeTimers()
      try {
        renderDrawing({ strokes, caption: "" })
        expect(onUpdate).not.toHaveBeenCalled()
        expect(mockSetStrokes).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it("coalesces stroke changes into a single debounced document write", () => {
      vi.useFakeTimers()
      try {
        renderDrawing({ strokes, caption: "" })
        drawOneStroke()
        drawOneStroke()
        expect(onUpdate).not.toHaveBeenCalled()
        flushDrawingWrites()
        expect(onUpdate).toHaveBeenCalledTimes(1)
        const args = onUpdate.mock.lastCall as unknown[]
        expect(args[0]).toBe("test-id")
        expect((args[1] as { strokes: unknown[] }).strokes).toHaveLength(3)
      } finally {
        vi.useRealTimers()
      }
    })

    it("does not write a stroke twice when the document echoes it back", () => {
      vi.useFakeTimers()
      try {
        const { rerender } = renderDrawing({ strokes, caption: "" })
        drawOneStroke()
        flushDrawingWrites()
        expect(onUpdate).toHaveBeenCalledTimes(1)
        const emitted = (onUpdate.mock.lastCall![1] as { strokes: unknown[] }).strokes
        // The parent re-renders with the very array that was written; the
        // editor must not push it back into the canvas.
        rerender(<BlockEditor block={makeBlock("drawing", { data: { strokes: emitted, caption: "" } } as any)} onUpdate={onUpdate} />)
        expect(mockSetStrokes).not.toHaveBeenCalled()
        expect(onUpdate).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it("pushes externally restored strokes into the canvas", () => {
      const restored = [
        { id: 1, pen: "pen", color: "#111111", size: 6, opacity: 1, points: [[0, 0, 0.5], [10, 10, 0.5]] },
        { id: 2, pen: "marker", color: "#ffd43b", size: 12, opacity: 0.6, points: [[5, 5, 0.5], [6, 6, 0.5]] },
      ]
      const { rerender } = render(<BlockEditor block={makeBlock("drawing", { data: { strokes, caption: "" } } as any)} onUpdate={onUpdate} />)
      expect(mockSetStrokes).not.toHaveBeenCalled()
      rerender(<BlockEditor block={makeBlock("drawing", { data: { strokes: restored, caption: "" } } as any)} onUpdate={onUpdate} />)
      expect(mockSetStrokes).toHaveBeenCalledTimes(1)
      expect(mockSetStrokes).toHaveBeenCalledWith(restored)
    })

    it("drops a pending local write when the document restores externally", () => {
      vi.useFakeTimers()
      try {
        const restored = [{ ...strokes[0], color: "#ff0000" }]
        const { rerender } = render(<BlockEditor block={makeBlock("drawing", { data: { strokes, caption: "" } } as any)} onUpdate={onUpdate} />)
        drawOneStroke()
        // An external restore arrives before the debounce fires.
        rerender(<BlockEditor block={makeBlock("drawing", { data: { strokes: restored, caption: "" } } as any)} onUpdate={onUpdate} />)
        expect(mockSetStrokes).toHaveBeenCalledWith(restored)
        flushDrawingWrites()
        expect(onUpdate).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it("seeds the stroke id counter past the stored max id on mount", () => {
      const withIds = [
        { ...strokes[0], id: 1 },
        { ...strokes[0], id: 7 },
      ]
      renderDrawing({ strokes: withIds, caption: "" })
      // One call per stored id, so fresh strokes can't collide.
      expect(mockNextId).toHaveBeenCalledTimes(7)
    })

    it("does not seed the counter for a blank drawing", () => {
      renderDrawing({ strokes: [], caption: "" })
      expect(mockNextId).not.toHaveBeenCalled()
    })

    it("flushes pending strokes when the editor unmounts", () => {
      vi.useFakeTimers()
      try {
        const { unmount } = renderDrawing({ strokes, caption: "" })
        drawOneStroke()
        expect(onUpdate).not.toHaveBeenCalled()
        unmount()
        expect(onUpdate).toHaveBeenCalledTimes(1)
        const args = onUpdate.mock.lastCall as unknown[]
        expect((args[1] as { strokes: unknown[] }).strokes).toHaveLength(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it("calls onUpdate when the width changes", () => {
      renderDrawing({ strokes, caption: "", width: "100%" })
      fireEvent.change(screen.getByRole("combobox", { name: "Drawing width" }), { target: { value: "50%" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { width: "50%" })
    })

    it("calls onUpdate when the caption changes", () => {
      renderDrawing({ strokes, caption: "" })
      fireEvent.change(screen.getByPlaceholderText("Drawing caption (optional)"), { target: { value: "Sketch" } })
      expect(onUpdate).toHaveBeenCalledWith("test-id", { caption: "Sketch" })
    })

    it("survives corrupt strokes data", () => {
      renderDrawing({ strokes: "garbage", caption: "" })
      expect(screen.getByTestId("draw-canvas")).toBeInTheDocument()
      expect(onUpdate).not.toHaveBeenCalled()
    })
  })

  describe("inline AI on structured blocks", () => {
    function mockInlineAiSuccess(data: unknown) {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: JSON.stringify(data), data }),
      })
    }

    it("shows preset and custom AI actions for a table with data", () => {
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByText("Rewrite")).toBeInTheDocument()
      expect(screen.getByPlaceholderText("Describe what you want...")).toBeInTheDocument()
    })

    it("hides presets but keeps the custom prompt for an empty table", () => {
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: [""], rows: [[""]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      expect(screen.queryByText("Rewrite")).toBeNull()
      expect(screen.getByPlaceholderText("Describe what you want...")).toBeInTheDocument()
    })

    it("hides presets for a blank chart so the custom prompt acts as a generator", () => {
      render(<BlockEditor block={makeBlock("barchart", { data: { title: "", caption: "", labels: ["", "", ""], datasets: [{ label: "", data: [0, 0, 0] }], colors: [] } } as any)} onUpdate={onUpdate} />)
      expect(screen.queryByText("Rewrite")).toBeNull()
      expect(screen.getByPlaceholderText("Describe what you want...")).toBeInTheDocument()
    })

    it("shows presets for a chart with labels but all-zero values", () => {
      render(<BlockEditor block={makeBlock("barchart", { data: { title: "", caption: "", labels: ["Jan", "Feb"], datasets: [{ label: "S", data: [0, 0] }], colors: [] } } as any)} onUpdate={onUpdate} />)
      expect(screen.getByText("Rewrite")).toBeInTheDocument()
    })

    it("shows an accessible loading state while an inline AI request is pending", async () => {
      let resolveFetch: (response: Response) => void = () => undefined
      globalThis.fetch = vi.fn().mockReturnValue(new Promise<Response>((resolve) => {
        resolveFetch = resolve
      }))
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"]], variant: "default" } } as any)} onUpdate={onUpdate} />)

      fireEvent.click(buttonByText(document.body, "Rewrite"))

      expect(screen.getByRole("status")).toHaveTextContent("Rewrite…")
      expect(screen.getByRole("status").parentElement).toHaveAttribute("aria-busy", "true")
      expect(screen.getByPlaceholderText("Describe what you want...")).toBeDisabled()

      resolveFetch({
        ok: true,
        json: async () => ({ result: JSON.stringify({ headers: ["A"], rows: [["1"]] }), data: { headers: ["A"], rows: [["1"]] } }),
      } as Response)
      await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
    })

    it("applies an accepted table suggestion", async () => {
      mockInlineAiSuccess({ headers: ["A", "B"], rows: [["1", "2"]] })
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
      fireEvent.click(buttonByText(document.body, "Keep"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { headers: ["A", "B"], rows: [["1", "2"]] })
    })

    it("applies an accepted chart suggestion", async () => {
      mockInlineAiSuccess({ title: "Sales", labels: ["A", "B"], datasets: [{ label: "S", data: [1, 2] }] })
      render(<BlockEditor block={makeBlock("barchart", { data: { title: "", labels: ["A"], datasets: [{ label: "S", data: [1] }], caption: "", colors: [], alignment: "center" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
      fireEvent.click(buttonByText(document.body, "Keep"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { title: "Sales", labels: ["A", "B"], datasets: [{ label: "S", data: [1, 2] }] })
    })

    it("generates a table from a custom prompt when the table is empty", async () => {
      mockInlineAiSuccess({ headers: ["A"], rows: [["1"]] })
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: [""], rows: [[""]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.change(screen.getByPlaceholderText("Describe what you want..."), { target: { value: "a table of fruit prices" } })
      fireEvent.click(buttonByText(document.body, "Go"))
      await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
      fireEvent.click(buttonByText(document.body, "Keep"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { headers: ["A"], rows: [["1"]] })
    })

    it("reports a no-op suggestion without showing a diff", async () => {
      mockInlineAiSuccess({ headers: ["A"], rows: [["1"]] })
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("No changes suggested"))
      expect(screen.queryByText("Keep")).toBeNull()
    })

    it("treats a server-trimmed echo of untrimmed data as a no-op", async () => {
      mockInlineAiSuccess({ headers: ["A"], rows: [["1"]] })
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: [" A "], rows: [[" 1 "]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("No changes suggested"))
      expect(screen.queryByText("Keep")).toBeNull()
    })

    it("treats a trimmed chart echo as a no-op", async () => {
      mockInlineAiSuccess({ title: "Sales", labels: ["Jan"], datasets: [{ label: "2024", data: [1] }] })
      render(<BlockEditor block={makeBlock("barchart", { data: { title: "  Sales  ", caption: "", labels: [" Jan "], datasets: [{ label: " 2024 ", data: [1] }], colors: [] } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("No changes suggested"))
      expect(screen.queryByText("Keep")).toBeNull()
    })

    it("toasts server error detail for invalid structured output", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: "The AI returned invalid table data", detail: "row 1 has 3 columns but expected 2" }),
      })
      render(<BlockEditor block={makeBlock("table", { data: { caption: "", headers: ["A"], rows: [["1"]], variant: "default" } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The AI returned invalid table data: row 1 has 3 columns but expected 2"))
      expect(screen.queryByText("Keep")).toBeNull()
    })

    it("applies accepted bullet suggestions for experience blocks", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: "Led team\nShipped product" }),
      })
      render(<BlockEditor block={makeBlock("experience", { data: { company: "C", role: "R", bullets: ["old bullet"], description: "", technologies: [] } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
      fireEvent.click(buttonByText(document.body, "Keep"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { bullets: ["Led team", "Shipped product"] })
    })

    it("applies accepted description suggestions for project blocks", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: "Improved performance" }),
      })
      render(<BlockEditor block={makeBlock("project", { data: { name: "P", description: "old desc", bullets: [""], technologies: [] } } as any)} onUpdate={onUpdate} />)
      fireEvent.click(buttonByText(document.body, "Rewrite"))
      await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
      fireEvent.click(buttonByText(document.body, "Keep"))
      expect(onUpdate).toHaveBeenCalledWith("test-id", { description: "Improved performance" })
    })
  })

  describe("inline AI on mermaid blocks", () => {
    const MOCK_SVG = '<svg viewBox="0 0 100 50"></svg>'
    const mockPreview = { svg: MOCK_SVG, viewBox: { width: 100, height: 50 } }

    // The mermaid editor schedules a 500 ms preview render on mount. Flush it
    // under fake timers before the AI interaction so the preview call can
    // never consume mock chains meant for the AI validation renders.
    async function flushMermaidPreview() {
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await act(async () => { await Promise.resolve() })
    }

    function renderMermaidEditor(data: Record<string, unknown>) {
      vi.mocked(renderMermaid).mockResolvedValue(mockPreview)
      render(<BlockEditor block={makeBlock("mermaid", { data } as any)} onUpdate={onUpdate} />)
    }

    it("shows diagram presets and the custom prompt for a mermaid block with source", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", caption: "" })
        await flushMermaidPreview()
        expect(screen.getByText("Simplify")).toBeInTheDocument()
        expect(screen.getByText("Expand")).toBeInTheDocument()
        expect(screen.getByText("Fix Syntax")).toBeInTheDocument()
        expect(screen.getByPlaceholderText("Describe how to change the diagram...")).toBeInTheDocument()
        expect(buttonByText(document.body, "Go")).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })

    it("hides presets and acts as a generator for an empty mermaid block", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "", caption: "" })
        await flushMermaidPreview()
        expect(screen.queryByText("Simplify")).toBeNull()
        expect(screen.queryByText("Expand")).toBeNull()
        expect(screen.queryByText("Fix Syntax")).toBeNull()
        expect(screen.getByPlaceholderText("Describe the diagram you want... e.g. signup flow")).toBeInTheDocument()
        expect(buttonByText(document.body, "Generate")).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })

    it("validates the proposal by rendering it and applies it on accept", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", theme: "dark", caption: "" })
        await flushMermaidPreview()
        vi.useRealTimers()
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ result: "flowchart LR\nA-->C" }),
        })
        fireEvent.click(buttonByText(document.body, "Fix Syntax"))
        await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
        expect(vi.mocked(renderMermaid)).toHaveBeenCalledWith("flowchart LR\nA-->C", "dark")
        expect(document.querySelector(".svg-fit svg")).not.toBeNull()
        fireEvent.click(buttonByText(document.body, "Keep"))
        expect(onUpdate).toHaveBeenCalledWith("test-id", { source: "flowchart LR\nA-->C" })
      } finally {
        vi.useRealTimers()
      }
    })

    it("retries with the render error appended when the proposal is invalid", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", caption: "" })
        await flushMermaidPreview()
        vi.useRealTimers()
        globalThis.fetch = vi.fn()
          .mockResolvedValueOnce({ ok: true, json: async () => ({ result: "bad syntax" }) })
          .mockResolvedValueOnce({ ok: true, json: async () => ({ result: "flowchart LR\nA-->C" }) })
        vi.mocked(renderMermaid)
          .mockRejectedValueOnce(new Error("Parse error on line 1"))
          .mockResolvedValueOnce(mockPreview)
        fireEvent.click(buttonByText(document.body, "Fix Syntax"))
        await waitFor(() => expect(buttonByText(document.body, "Keep")).toBeInTheDocument())
        expect(globalThis.fetch).toHaveBeenCalledTimes(2)
        const retryPrompt = JSON.parse((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[1][1].body).prompt
        expect(retryPrompt).toContain("Parse error on line 1")
        fireEvent.click(buttonByText(document.body, "Keep"))
        expect(onUpdate).toHaveBeenCalledWith("test-id", { source: "flowchart LR\nA-->C" })
      } finally {
        vi.useRealTimers()
      }
    })

    it("gives up and toasts after repeated invalid proposals", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", caption: "" })
        await flushMermaidPreview()
        vi.useRealTimers()
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ result: "bad syntax" }),
        })
        vi.mocked(renderMermaid).mockRejectedValue(new Error("Parse error"))
        fireEvent.click(buttonByText(document.body, "Fix Syntax"))
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The AI produced an invalid diagram"))
        expect(globalThis.fetch).toHaveBeenCalledTimes(3)
        expect(screen.queryByText("Keep")).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it("reports a no-op echo without rendering or showing a diff", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", caption: "" })
        await flushMermaidPreview()
        vi.useRealTimers()
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ result: "flowchart LR\nA-->B" }),
        })
        fireEvent.click(buttonByText(document.body, "Fix Syntax"))
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("No changes suggested"))
        expect(vi.mocked(renderMermaid)).toHaveBeenCalledTimes(1)
        expect(screen.queryByText("Keep")).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it("surfaces request failures without retrying", async () => {
      vi.useFakeTimers()
      try {
        renderMermaidEditor({ source: "flowchart LR\nA-->B", caption: "" })
        await flushMermaidPreview()
        vi.useRealTimers()
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: false,
          json: async () => ({ error: "AI request failed" }),
        })
        fireEvent.click(buttonByText(document.body, "Fix Syntax"))
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("AI request failed"))
        expect(globalThis.fetch).toHaveBeenCalledTimes(1)
        expect(screen.queryByText("Keep")).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })
  })
})

describe("text-font block editor registry pin", () => {
  it("renders a FontFamilyPicker in exactly the text-font block editors", () => {
    // Pins block-editor.tsx against TEXT_FONT_BLOCK_TYPES (types/block.ts):
    // a new text block that gets a font in its schema/renderer but no
    // picker in its editor fails here.
    const source = readFileSync(resolve(import.meta.dirname, "./block-editor.tsx"), "utf8")
    const pickers = (source.match(/<FontFamilyPicker[ >]/g) ?? []).length
    expect(pickers).toBe(TEXT_FONT_BLOCK_TYPES.length)
  })

  it("declares a text-font block type for every block type", () => {
    for (const type of TEXT_FONT_BLOCK_TYPES) {
      expect(ALL_BLOCK_TYPES).toContain(type)
    }
  })
})
