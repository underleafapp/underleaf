import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const { speechState } = vi.hoisted(() => ({
  speechState: {
    isSupported: true,
    isRecording: false,
    transcript: "",
    interimTranscript: "",
    error: null as string | null,
    start: vi.fn(),
    stop: vi.fn(),
    toggle: vi.fn(),
    resetTranscript: vi.fn(),
  },
}))

vi.mock("@/lib/use-speech-recognition", () => ({
  useSpeechRecognition: () => speechState,
}))

vi.mock("@/lib/image-compression", () => ({
  assertImageDecodable: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/ocr", () => ({
  extractFileText: vi.fn().mockResolvedValue("extracted text"),
  serverOcrImage: vi.fn().mockResolvedValue(null),
}))

import { ChatInput } from "./chat-input"

const getTextarea = () =>
  screen.getByPlaceholderText("Type a message...") as HTMLTextAreaElement
const getMic = () =>
  screen.getByRole("button", { name: /voice dictation|stop recording/i })
const getSendButton = () => screen.getByRole("button", { name: "Send message" })

beforeEach(() => {
  vi.clearAllMocks()
  speechState.isSupported = true
  speechState.isRecording = false
  speechState.transcript = ""
  speechState.interimTranscript = ""
  speechState.error = null
})

describe("ChatInput dictation", () => {
  it("appends the dictation transcript to text typed before recording", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatInput onSend={() => {}} />)
    const textarea = getTextarea()
    await user.type(textarea, "note:")

    await user.click(getMic())
    speechState.isRecording = true
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("note:")

    speechState.transcript = "hello"
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("note: hello")

    speechState.interimTranscript = "world"
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("note: hello world")

    speechState.transcript = "hello world"
    speechState.interimTranscript = ""
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("note: hello world")
  })

  it("starts dictation with an empty base from the current input", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const textarea = getTextarea()
    await user.type(textarea, "base")

    await user.click(getMic())
    expect(speechState.toggle).toHaveBeenCalledTimes(1)
    expect(speechState.resetTranscript).toHaveBeenCalledTimes(1)
    expect(textarea).toHaveValue("base")
  })

  it("lets the user edit mid-dictation without being clobbered", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatInput onSend={() => {}} />)
    const textarea = getTextarea()

    await user.click(getMic())
    speechState.isRecording = true
    speechState.transcript = "hello"
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("hello")

    await user.type(textarea, "!")
    expect(textarea).toHaveValue("hello!")

    speechState.interimTranscript = " world"
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("hello!")

    speechState.transcript = "hello world"
    speechState.interimTranscript = ""
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("hello!")

    speechState.isRecording = false
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("hello!")
  })

  it("keeps the dictation text after stopping", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatInput onSend={() => {}} />)
    const textarea = getTextarea()
    await user.type(textarea, "base")

    await user.click(getMic())
    speechState.isRecording = true
    speechState.transcript = "dictated"
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("base dictated")

    await user.click(getMic())
    expect(speechState.toggle).toHaveBeenCalledTimes(2)

    speechState.isRecording = false
    rerender(<ChatInput onSend={() => {}} />)
    expect(textarea).toHaveValue("base dictated")
  })

  it("sends the full dictation text and resets", async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    const { rerender } = render(<ChatInput onSend={onSend} />)
    const textarea = getTextarea()
    await user.type(textarea, "base")

    await user.click(getMic())
    speechState.isRecording = true
    speechState.transcript = "dictated"
    rerender(<ChatInput onSend={onSend} />)
    expect(textarea).toHaveValue("base dictated")

    await user.click(getSendButton())
    expect(onSend).toHaveBeenCalledWith("base dictated", undefined)
    expect(speechState.toggle).toHaveBeenCalled()
    expect(speechState.resetTranscript).toHaveBeenCalled()
  })

  it("shows the listening placeholder while recording", async () => {
    const { rerender } = render(<ChatInput onSend={() => {}} />)
    speechState.isRecording = true
    rerender(<ChatInput onSend={() => {}} />)
    expect(screen.getByPlaceholderText("Listening...")).toBeInTheDocument()
  })

  it("surfaces dictation errors on the mic button", async () => {
    const { rerender } = render(<ChatInput onSend={() => {}} />)
    speechState.error = "not-allowed"
    rerender(<ChatInput onSend={() => {}} />)
    expect(
      screen.getByRole("button", { name: /microphone access denied/i }),
    ).toBeInTheDocument()
  })
})
