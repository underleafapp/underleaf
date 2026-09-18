import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Children, cloneElement } from "react"

vi.mock("@/lib/image-compression", () => ({
  assertImageDecodable: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSeparator: () => null,
  DropdownMenuRadioGroup: ({ children, onValueChange }: any) => (
    <div>{Children.map(children, (child) => cloneElement(child, { onValueChange }))}</div>
  ),
  DropdownMenuRadioItem: ({ children, value, onValueChange }: any) => (
    <button type="button" onClick={() => onValueChange?.(value)}>{children}</button>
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

  it("focuses the composer when a focus request is issued", async () => {
    render(<ChatInput onSend={() => {}} focusRequestId="block-edit-1" />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await waitFor(() => expect(textarea).toHaveFocus())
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

  it("accepts HEIC attachments as-is (native support)", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    const heicFile = new File(["heic-data"], "IMG_0001.HEIC", { type: "image/heic" })
    await user.upload(fileInput, heicFile)
    expect(await screen.findByText("IMG_0001.HEIC")).toBeInTheDocument()
    expect(screen.getByText(/^Ready · Image ·/)).toBeInTheDocument()
  })

  it("rejects HEIC attachments the browser cannot decode", async () => {
    const { assertImageDecodable } = await import("@/lib/image-compression")
    vi.mocked(assertImageDecodable).mockRejectedValueOnce(
      new Error("This HEIC/HEIF image can't be opened in your browser. Please convert it to JPEG or PNG and try again."),
    )
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    const heicFile = new File(["heic-data"], "IMG_0001.HEIC", { type: "image/heic" })
    await user.upload(fileInput, heicFile)
    expect(await screen.findByText(/can't be opened in your browser/i)).toBeInTheDocument()
    expect(screen.queryByText("IMG_0001.HEIC")).not.toBeInTheDocument()
  })

  it("shows upload progress and disables removal while image uploads are in flight", async () => {
    let resolveUpload: ((url: string) => void) | null = null
    const onUploadImage = vi.fn((_file: File, _id: string, onProgress?: (pct: number) => void) => {
      onProgress?.(45)
      return new Promise<string>((resolve) => {
        resolveUpload = resolve
      })
    })
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} onUploadImage={onUploadImage} />)
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    const pngFile = new File(["data"], "photo.png", { type: "image/png" })
    await user.upload(fileInput, pngFile)

    expect(await screen.findByText("Uploading 45%")).toBeInTheDocument()
    expect(document.querySelector('[data-slot="attachment"][data-state="uploading"] [data-slot="attachment-title"]')).toHaveClass("group-data-[state=uploading]/attachment:shimmer")
    expect(getSendButton()).toBeDisabled()
    expect(screen.getByRole("button", { name: "Remove photo.png" })).toBeDisabled()
    expect(onSend).not.toHaveBeenCalled()

    await act(async () => {
      resolveUpload?.("/api/uploads/abc")
      await Promise.resolve()
    })

    await waitFor(() => expect(getSendButton()).toBeEnabled())
    await user.click(getSendButton())
    await waitFor(() => expect(onSend).toHaveBeenCalled())
    expect(onSend).toHaveBeenCalledWith(
      "Please review the attached image.",
      expect.anything(),
    )
    expect(onUploadImage.mock.calls[0]?.[1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  })

  it("does not send failed image uploads and retries them in place", async () => {
    const onUploadImage = vi.fn()
      .mockRejectedValueOnce(new Error("upload failed"))
      .mockResolvedValueOnce("/api/uploads/retried-image")
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} onUploadImage={onUploadImage} />)
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    const pngFile = new File(["data"], "photo.png", { type: "image/png" })
    await user.upload(fileInput, pngFile)

    expect(await screen.findByText(/upload failed.*select it again/i)).toBeInTheDocument()
    expect(onSend).not.toHaveBeenCalled()
    expect(onUploadImage).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole("button", { name: "Retry photo.png" }))
    await waitFor(() => expect(getSendButton()).toBeEnabled())
    await user.click(getSendButton())
    await waitFor(() => expect(onSend).toHaveBeenCalledOnce())
    const [message, attachments] = onSend.mock.calls[0] as [string, Array<{ preview: string }>]
    expect(message).toBe("Please review the attached image.")
    expect(attachments[0].preview).toBe("/api/uploads/retried-image")
    expect(onUploadImage).toHaveBeenCalledTimes(2)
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

  it("shows a reasoning picker without legacy agent mode controls", () => {
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="premium"
        modelName="GPT-5.6 Luna"
        reasoningEffort="medium"
        onReasoningEffortChange={() => {}}
      />,
    )
    expect(screen.getByText("GPT-5.6 Luna · Medium")).toBeInTheDocument()
    expect(screen.queryByText("Auto")).not.toBeInTheDocument()
    expect(screen.queryByText("Build")).not.toBeInTheDocument()
    expect(screen.queryByText("Plan")).not.toBeInTheDocument()
  })

  it("shows a static model label with no picker for free users", () => {
    render(<ChatInput onSend={() => {}} userPlan="free" modelName="GPT-5.4 Mini" />)
    expect(screen.getByText("GPT-5.4 Mini")).toBeInTheDocument()
    expect(screen.queryByText("Auto")).not.toBeInTheDocument()
    expect(screen.queryByText(/DeepSeek/)).not.toBeInTheDocument()
    expect(screen.queryByText("Build")).not.toBeInTheDocument()
    expect(screen.queryByText("Plan")).not.toBeInTheDocument()
  })

  it("hides the model label for anonymous users", () => {
    render(<ChatInput onSend={() => {}} userPlan="anonymous" modelName="Gemini 3.5 Flash Lite" />)
    expect(screen.queryByText("Gemini 3.5 Flash Lite")).not.toBeInTheDocument()
  })

  it("updates the reasoning effort from the premium picker", async () => {
    const user = userEvent.setup()
    const onReasoningEffortChange = vi.fn()
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="premium"
        modelName="GPT-5.6 Luna"
        reasoningEffort="medium"
        onReasoningEffortChange={onReasoningEffortChange}
      />,
    )
    await user.click(screen.getByText("High"))
    expect(onReasoningEffortChange).toHaveBeenCalledWith("high")
  })

  it("updates the model from the premium picker", async () => {
    const user = userEvent.setup()
    const onModelPreferenceChange = vi.fn()
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="premium"
        modelName="GPT-5.6 Luna"
        modelPreference="auto"
        onModelPreferenceChange={onModelPreferenceChange}
      />,
    )
    await user.click(screen.getByText("GPT-5.4 Mini"))
    expect(onModelPreferenceChange).toHaveBeenCalledWith("gpt-5.4-mini")
  })

  it("does not expose an agent mode request control", () => {
    render(<ChatInput onSend={() => {}} userPlan="free" modelName="GPT-5.4 Mini" />)
    expect(screen.queryByRole("button", { name: /Plan|Build/i })).not.toBeInTheDocument()
  })

  it("renders Queue button when blockSend is true and followUpMode is queue", () => {
    render(<ChatInput onSend={() => {}} onQueue={() => {}} blockSend={true} followUpMode="queue" />)
    expect(screen.getByRole("button", { name: "Queue message" })).toBeInTheDocument()
  })

  it("renders Steer button when blockSend is true and followUpMode is steer", () => {
    render(<ChatInput onSend={() => {}} onSteer={() => {}} blockSend={true} followUpMode="steer" />)
    expect(screen.getByRole("button", { name: "Steer active turn" })).toBeInTheDocument()
  })

  it("calls onQueue on Enter when followUpMode is queue, and onSteer on Cmd+Enter", async () => {
    const user = userEvent.setup()
    const onQueue = vi.fn()
    const onSteer = vi.fn()
    render(
      <ChatInput
        onSend={() => {}}
        onQueue={onQueue}
        onSteer={onSteer}
        blockSend={true}
        followUpMode="queue"
      />,
    )
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "queue this{Enter}")
    expect(onQueue).toHaveBeenCalledWith("queue this", undefined)
    expect(onSteer).not.toHaveBeenCalled()

    onQueue.mockClear()
    await user.type(textarea, "steer this{Meta>}{Enter}{/Meta}")
    expect(onSteer).toHaveBeenCalledWith("steer this", undefined)
  })

  it("calls onSteer on Enter when followUpMode is steer, and onQueue on Cmd+Enter", async () => {
    const user = userEvent.setup()
    const onQueue = vi.fn()
    const onSteer = vi.fn()
    render(
      <ChatInput
        onSend={() => {}}
        onQueue={onQueue}
        onSteer={onSteer}
        blockSend={true}
        followUpMode="steer"
      />,
    )
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "steer this{Enter}")
    expect(onSteer).toHaveBeenCalledWith("steer this", undefined)
    expect(onQueue).not.toHaveBeenCalled()

    onSteer.mockClear()
    await user.type(textarea, "queue this{Meta>}{Enter}{/Meta}")
    expect(onQueue).toHaveBeenCalledWith("queue this", undefined)
  })
})
