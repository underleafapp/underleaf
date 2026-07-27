import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act } from "@testing-library/react"

type RecognitionHandler = ((event: any) => void) | null

function createMockRecognition() {
  const handlers: Record<string, RecognitionHandler> = {}
  return {
    continuous: false,
    interimResults: false,
    lang: "",
    onresult: null as RecognitionHandler,
    onerror: null as RecognitionHandler,
    onend: null as RecognitionHandler,
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  }
}

let mockRecognition: ReturnType<typeof createMockRecognition>

beforeEach(() => {
  mockRecognition = createMockRecognition()
  const MockCtor = vi.fn(() => mockRecognition)
  ;(globalThis as any).webkitSpeechRecognition = MockCtor
  ;(globalThis as any).SpeechRecognition = undefined
})

async function loadHook() {
  const { useSpeechRecognition } = await import("./use-speech-recognition")
  return renderHook(() => useSpeechRecognition())
}

describe("useSpeechRecognition", () => {
  it("detects browser support", async () => {
    const { result } = await loadHook()
    expect(result.current.isSupported).toBe(true)
  })

  it("returns isSupported false when API unavailable", async () => {
    ;(globalThis as any).webkitSpeechRecognition = undefined
    const { result } = await loadHook()
    expect(result.current.isSupported).toBe(false)
  })

  it("starts recording and sets isRecording true", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())
    expect(result.current.isRecording).toBe(true)
    expect(mockRecognition.start).toHaveBeenCalled()
  })

  it("does not start when unsupported", async () => {
    ;(globalThis as any).webkitSpeechRecognition = undefined
    const { result } = await loadHook()
    await act(() => result.current.start())
    expect(result.current.isRecording).toBe(false)
  })

  it("stops recording", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())
    await act(() => result.current.stop())
    expect(result.current.isRecording).toBe(false)
    expect(mockRecognition.stop).toHaveBeenCalled()
  })

  it("toggles recording state", async () => {
    const { result } = await loadHook()
    await act(() => result.current.toggle())
    expect(result.current.isRecording).toBe(true)
    await act(() => result.current.toggle())
    expect(result.current.isRecording).toBe(false)
  })

  it("collects final transcript from recognition results", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onresult!({
        results: [
          { isFinal: true, [0]: { transcript: "hello world" } },
        ],
      } as any)
    })

    expect(result.current.transcript).toBe("hello world")
  })

  it("collects interim transcript", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onresult!({
        results: [
          { isFinal: false, [0]: { transcript: "partial" } },
        ],
      } as any)
    })

    expect(result.current.interimTranscript).toBe("partial")
  })

  it("appends to existing transcript with space separator", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onresult!({
        results: [
          { isFinal: true, [0]: { transcript: "first" } },
        ],
      } as any)
    })

    act(() => {
      mockRecognition.onresult!({
        results: [
          { isFinal: true, [0]: { transcript: "second" } },
        ],
      } as any)
    })

    expect(result.current.transcript).toBe("first second")
  })

  it("sets error on recognition error", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onerror!({ error: "not-allowed" } as any)
    })

    expect(result.current.error).toBe("not-allowed")
    expect(result.current.isRecording).toBe(false)
  })

  it("ignores aborted errors", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onerror!({ error: "aborted" } as any)
    })

    expect(result.current.isRecording).toBe(true)
  })

  it("ignores no-speech errors", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onerror!({ error: "no-speech" } as any)
    })

    expect(result.current.error).toBeNull()
  })

  it("restarts recognition on onend when still recording", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    mockRecognition.start.mockClear()

    act(() => {
      mockRecognition.onend!()
    })

    expect(mockRecognition.start).toHaveBeenCalled()
  })

  it("sets isRecording false on onend when stopped", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())
    await act(() => result.current.stop())

    act(() => {
      mockRecognition.onend!()
    })

    expect(result.current.isRecording).toBe(false)
  })

  it("resets transcript on resetTranscript", async () => {
    const { result } = await loadHook()
    await act(() => result.current.start())

    act(() => {
      mockRecognition.onresult!({
        results: [
          { isFinal: true, [0]: { transcript: "data" } },
        ],
      } as any)
    })

    await act(() => result.current.resetTranscript())
    expect(result.current.transcript).toBe("")
    expect(result.current.interimTranscript).toBe("")
    expect(result.current.error).toBeNull()
  })

  it("cleans up on unmount", async () => {
    const { result, unmount } = await loadHook()
    await act(() => result.current.start())
    unmount()
    expect(mockRecognition.stop).toHaveBeenCalled()
  })
})
