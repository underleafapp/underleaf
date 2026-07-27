import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"

let mockRecognition: any

beforeEach(() => {
  mockRecognition = {
    continuous: false,
    interimResults: false,
    lang: "",
    onresult: null as any,
    onerror: null as any,
    onend: null as any,
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  }

  const ctor = vi.fn(() => mockRecognition)
  ;(window as any).webkitSpeechRecognition = ctor
  ;(window as any).SpeechRecognition = undefined
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function loadHook() {
  vi.resetModules()
  const mod = await import("./use-speech-recognition")
  return mod.useSpeechRecognition
}

describe("useSpeechRecognition", () => {
  it("detects browser support", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())
    expect(result.current.isSupported).toBe(true)
  })

  it("returns isSupported false when API unavailable", async () => {
    ;(window as any).webkitSpeechRecognition = undefined
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())
    expect(result.current.isSupported).toBe(false)
  })

  it("calls recognition.start on start", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(mockRecognition.start).toHaveBeenCalled()
    expect(mockRecognition.continuous).toBe(true)
    expect(mockRecognition.interimResults).toBe(true)
    expect(mockRecognition.lang).toBe("en-US")
  })

  it("calls recognition.stop on stop", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => { result.current.stop() })
    expect(mockRecognition.stop).toHaveBeenCalled()
  })

  it("sets error on recognition error", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onerror({ error: "not-allowed" })
    })
    expect(result.current.error).toBe("not-allowed")
  })

  it("ignores aborted errors", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onerror({ error: "aborted" })
    })
    expect(result.current.error).toBeNull()
  })

  it("ignores no-speech errors", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onerror({ error: "no-speech" })
    })
    expect(result.current.error).toBeNull()
  })

  it("collects final transcript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onresult({
        results: [
          { isFinal: true, [0]: { transcript: "hello world" } },
        ],
      })
    })
    expect(result.current.transcript).toBe("hello world")
  })

  it("collects interim transcript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onresult({
        results: [
          { isFinal: false, [0]: { transcript: "partial" } },
        ],
      })
    })
    expect(result.current.interimTranscript).toBe("partial")
  })

  it("appends to transcript with space separator", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onresult({
        results: [
          { isFinal: true, [0]: { transcript: "first" } },
        ],
      })
    })
    act(() => {
      mockRecognition.onresult({
        results: [
          { isFinal: true, [0]: { transcript: "second" } },
        ],
      })
    })
    expect(result.current.transcript).toBe("first second")
  })

  it("resets transcript on resetTranscript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onresult({
        results: [
          { isFinal: true, [0]: { transcript: "data" } },
        ],
      })
    })
    expect(result.current.transcript).toBe("data")

    act(() => { result.current.resetTranscript() })
    expect(result.current.transcript).toBe("")
    expect(result.current.interimTranscript).toBe("")
    expect(result.current.error).toBeNull()
  })

  it("toggles recording", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.toggle() })
    expect(mockRecognition.start).toHaveBeenCalled()

    act(() => { result.current.toggle() })
    expect(mockRecognition.stop).toHaveBeenCalled()
  })

  it("does not start when unsupported", async () => {
    ;(window as any).webkitSpeechRecognition = undefined
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(result.current.isRecording).toBe(false)
  })

  it("stops recording on error", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      mockRecognition.onerror({ error: "not-allowed" })
    })
    expect(result.current.isRecording).toBe(false)
  })

  it("cleans up on unmount", async () => {
    const useSpeechRecognition = await loadHook()
    const { result, unmount } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    unmount()
    expect(mockRecognition.stop).toHaveBeenCalled()
  })
})
