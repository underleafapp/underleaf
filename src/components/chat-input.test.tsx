import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

vi.mock("@/lib/image-compression", () => ({
  ensureDecodableImage: vi.fn(async (file: File) => {
    if (/^image\/heic/i.test(file.type) || /^image\/heif/i.test(file.type)) {
      const base = file.name.replace(/\.(heic|heif)$/i, "")
      return new File(["converted"], `${base || "image"}.jpg`, { type: "image/jpeg" })
    }
    return file
  }),
}))

vi.mock("@/lib/ocr", () => ({
  extractFileText: vi.fn().mockResolvedValue("extracted text"),
  serverOcrImage: vi.fn().mockResolvedValue(null),
}))

let mockRadioGroupOnValueChange: ((value: string) => void) | null = null

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSeparator: () => null,
  DropdownMenuRadioGroup: ({ children, onValueChange }: any) => {
    mockRadioGroupOnValueChange = onValueChange
    return <div>{children}</div>
  },
  DropdownMenuRadioItem: ({ children, value }: any) => (
    <button type="button" onClick={() => mockRadioGroupOnValueChange?.(value)}>{children}</button>
  ),
  DropdownMenuSub: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSubContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSubTrigger: ({ children }: any) => <div>{children}</div>,
}))

import { ChatInput } from "./chat-input"

const getSendButton = () => screen.getByRole("button", { name: "Send message" })

beforeEach(() => {
  vi.clearAllMocks()
})

describe("ChatInput", () => {
  it("renders textarea and send button", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(screen.getByPlaceholderText("Type a message...")).toBeInTheDocument()
    expect(getSendButton()).toBeInTheDocument()
  })

  it("disables button when input is empty", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(getSendButton()).toBeDisabled()
  })

  it("enables button when input has text", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    expect(getSendButton()).toBeEnabled()
  })

  it("calls onSend with trimmed text on submit", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello world")
    await user.click(getSendButton())
    expect(onSend).toHaveBeenCalledWith("hello world", undefined)
  })

  it("calls onSend on Enter (without Shift)", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "test{Enter}")
    expect(onSend).toHaveBeenCalledWith("test", undefined)
  })

  it("clears input after sending", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(getSendButton())
    expect(textarea).toHaveValue("")
  })

  it("does not send when disabled", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} disabled />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(getSendButton())
    expect(onSend).not.toHaveBeenCalled()
  })

  it("shows spinner when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const button = getSendButton()
    const spinner = button.querySelector("svg.animate-spin")
    expect(spinner).toBeTruthy()
  })

  it("renders a hidden file input for attachments", () => {
    render(<ChatInput onSend={() => {}} />)
    const fileInput = document.querySelector('input[type="file"]')
    expect(fileInput).toBeInTheDocument()
    expect(fileInput).toHaveClass("hidden")
  })

  it("converts HEIC attachments to JPEG", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    const heicFile = new File(["heic-data"], "IMG_0001.HEIC", { type: "image/heic" })
    await user.upload(fileInput, heicFile)
    expect(await screen.findByText("IMG_0001.jpg")).toBeInTheDocument()
    expect(screen.getByText(/^Image ·/)).toBeInTheDocument()
  })

  it("disables all buttons when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const buttons = screen.getAllByRole("button")
    buttons.forEach(btn => expect(btn).toBeDisabled())
  })

  it("shows spinner indicator in send button when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const button = screen.getByRole("button", { name: "Send message" })
    expect(button.querySelector("svg")).toBeTruthy()
  })

  it("shows a reasoning picker instead of the model dropdown for premium users", () => {
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="premium"
        modelName="DeepSeek V4 Flash"
        reasoningEffort="low"
        onReasoningEffortChange={() => {}}
      />,
    )
    expect(screen.getByText("DeepSeek V4 Flash · Low")).toBeInTheDocument()
    expect(screen.queryByText("Auto")).not.toBeInTheDocument()
  })

  it("shows a static model label with no picker for free users", () => {
    render(<ChatInput onSend={() => {}} userPlan="free" modelName="GPT-5.4 Mini" />)
    expect(screen.getByText("GPT-5.4 Mini")).toBeInTheDocument()
    expect(screen.queryByText("Auto")).not.toBeInTheDocument()
    expect(screen.queryByText(/DeepSeek/)).not.toBeInTheDocument()
  })

  it("updates the reasoning effort from the premium picker", async () => {
    const user = userEvent.setup()
    const onReasoningEffortChange = vi.fn()
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="premium"
        modelName="DeepSeek V4 Flash"
        reasoningEffort="low"
        onReasoningEffortChange={onReasoningEffortChange}
      />,
    )
    await user.click(screen.getByText("Max"))
    expect(onReasoningEffortChange).toHaveBeenCalledWith("max")
  })


})
