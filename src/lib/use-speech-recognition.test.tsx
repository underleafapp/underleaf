import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"

interface MockRecognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onresult: ((event: any) => void) | null
  onerror: ((event: any) => void) | null
  onend: (() => void) | null
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
  abort: ReturnType<typeof vi.fn>
}

let recognitions: MockRecognition[]

function makeRecognition(): MockRecognition {
  const rec: MockRecognition = {
    continuous: false,
    interimResults: false,
    lang: "",
    onstart: null,
    onresult: null,
    onerror: null,
    onend: null,
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  }
  recognitions.push(rec)
  return rec
}

function spoken(isFinal: boolean, transcript: string) {
  return { isFinal, 0: { transcript } }
}

beforeEach(() => {
  recognitions = []
  const ctor = vi.fn(() => makeRecognition())
  ;(window as any).webkitSpeechRecognition = ctor
  ;(window as any).SpeechRecognition = undefined
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function loadHook() {
  vi.resetModules()
  const mod = await import("./use-speech-recognition")
  return mod.useSpeechRecognition
}

const latest = () => recognitions[recognitions.length - 1]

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

  it("configures and starts the recognizer", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(latest().start).toHaveBeenCalled()
    expect(latest().continuous).toBe(true)
    expect(latest().interimResults).toBe(true)
    expect(latest().lang).toBe("en-US")
    expect(result.current.isRecording).toBe(true)
  })

  it("uses the browser locale as the recognition language", async () => {
    Object.defineProperty(navigator, "language", {
      value: "fr-FR",
      configurable: true,
    })
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(latest().lang).toBe("fr-FR")
  })

  it("calls recognition.stop on stop", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => { result.current.stop() })
    expect(rec.stop).toHaveBeenCalled()
    expect(result.current.isRecording).toBe(false)
  })

  it("sets error on recognition error", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onerror?.({ error: "not-allowed" })
    })
    expect(result.current.error).toBe("not-allowed")
  })

  it("ignores aborted errors", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onerror?.({ error: "aborted" })
    })
    expect(result.current.error).toBeNull()
    expect(result.current.isRecording).toBe(true)
  })

  it("collects final transcript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [spoken(true, "hello world")] })
    })
    expect(result.current.transcript).toBe("hello world")
  })

  it("collects interim transcript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [spoken(false, "partial")] })
    })
    expect(result.current.interimTranscript).toBe("partial")
  })

  it("moves interim text into the final transcript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [spoken(false, "part")], resultIndex: 0 })
    })
    expect(result.current.interimTranscript).toBe("part")

    act(() => {
      latest().onresult?.({ results: [spoken(true, "partial")], resultIndex: 0 })
    })
    expect(result.current.transcript).toBe("partial")
    expect(result.current.interimTranscript).toBe("")
  })

  it("appends new finals with a space separator", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [spoken(true, "first")], resultIndex: 0 })
    })
    act(() => {
      latest().onresult?.({
        results: [spoken(true, "first"), spoken(true, "second")],
        resultIndex: 1,
      })
    })
    expect(result.current.transcript).toBe("first second")
  })

  it("does not duplicate finals from cumulative results lists", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onresult?.({ results: [spoken(true, "first")], resultIndex: 0 })
    })
    act(() => {
      rec.onresult?.({
        results: [spoken(true, "first"), spoken(true, "second")],
        resultIndex: 1,
      })
    })
    act(() => {
      rec.onresult?.({
        results: [spoken(true, "first"), spoken(true, "second"), spoken(true, "third")],
        resultIndex: 2,
      })
    })
    expect(result.current.transcript).toBe("first second third")
  })

  it("handles stale resultIndex replays without duplicating", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onresult?.({ results: [spoken(true, "first")], resultIndex: 0 })
    })
    act(() => {
      rec.onresult?.({ results: [spoken(true, "first"), spoken(true, "second")], resultIndex: 0 })
    })
    act(() => {
      rec.onresult?.({
        results: [spoken(true, "first"), spoken(true, "second"), spoken(true, "third")],
        resultIndex: 0,
      })
    })
    expect(result.current.transcript).toBe("first second third")
  })

  it("handles results with no alternatives without crashing", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [{ isFinal: true }, { isFinal: false }] })
    })
    expect(result.current.transcript).toBe("")
    expect(result.current.interimTranscript).toBe("")
  })

  it("resets transcript on resetTranscript", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onresult?.({ results: [spoken(true, "data")] })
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
    expect(latest().start).toHaveBeenCalled()

    act(() => { result.current.toggle() })
    expect(latest().stop).toHaveBeenCalled()
  })

  it("does not start when unsupported", async () => {
    ;(window as any).webkitSpeechRecognition = undefined
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(result.current.isRecording).toBe(false)
  })

  it("stops recording on fatal error", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => {
      latest().onerror?.({ error: "not-allowed" })
    })
    expect(result.current.isRecording).toBe(false)
  })

  it("keeps recording across re-renders", async () => {
    const useSpeechRecognition = await loadHook()
    const { result, rerender } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()

    act(() => { rerender() })
    act(() => { rerender() })
    act(() => {
      rec.onresult?.({ results: [spoken(true, "hello")] })
    })

    expect(result.current.isRecording).toBe(true)
    expect(result.current.transcript).toBe("hello")
    expect(rec.stop).not.toHaveBeenCalled()
    expect(rec.abort).not.toHaveBeenCalled()
  })

  it("releases the session on fatal errors and ignores trailing events", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onerror?.({ error: "audio-capture" })
    })

    expect(result.current.isRecording).toBe(false)
    expect(result.current.error).toBe("audio-capture")
    expect(rec.stop).toHaveBeenCalled()
    expect(rec.abort).toHaveBeenCalled()

    act(() => {
      rec.onend?.()
      rec.onerror?.({ error: "network" })
    })
    expect(result.current.isRecording).toBe(false)
    expect(result.current.error).toBe("audio-capture")
  })

  it("keeps listening on no-speech when the session recently heard speech", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onresult?.({ results: [spoken(false, "speaking")] })
    })
    act(() => {
      rec.onerror?.({ error: "no-speech" })
    })
    expect(result.current.isRecording).toBe(true)
    expect(rec.abort).not.toHaveBeenCalled()
  })

  it("auto-stops a fully silent session via the watchdog", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()

    act(() => { vi.advanceTimersByTime(30_001) })

    expect(result.current.isRecording).toBe(false)
    expect(result.current.error).toBe("no-speech")
    expect(rec.abort).toHaveBeenCalled()
  })

  it("restarts the session on unexpected end while listening", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onstart?.()
      rec.onend?.()
    })
    expect(result.current.isRecording).toBe(true)

    act(() => { vi.advanceTimersByTime(250) })
    expect(recognitions.length).toBe(2)
    expect(recognitions[1].start).toHaveBeenCalled()
    expect(result.current.isRecording).toBe(true)
  })

  it("does not restart after an explicit stop", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => { result.current.stop() })
    act(() => { rec.onend?.() })
    act(() => { vi.advanceTimersByTime(1_000) })

    expect(recognitions.length).toBe(1)
    expect(result.current.isRecording).toBe(false)
  })

  it("accepts the final result flush delivered after stop", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => { result.current.stop() })
    act(() => {
      rec.onresult?.({ results: [spoken(true, "last words")] })
    })

    expect(result.current.transcript).toBe("last words")
    expect(result.current.isRecording).toBe(false)
  })

  it("retries network errors once per user session, then fails", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => { latest().onerror?.({ error: "network" }) })
    act(() => { vi.advanceTimersByTime(250) })
    expect(recognitions.length).toBe(2)
    expect(result.current.isRecording).toBe(true)

    act(() => { latest().onerror?.({ error: "network" }) })
    act(() => { vi.advanceTimersByTime(1_000) })
    expect(recognitions.length).toBe(2)
    expect(result.current.isRecording).toBe(false)
    expect(result.current.error).toBe("network")
  })

  it("gives a fresh retry budget on a new user-initiated session", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    act(() => { latest().onerror?.({ error: "network" }) })
    act(() => { vi.advanceTimersByTime(250) })
    act(() => { latest().onerror?.({ error: "network" }) })
    act(() => { vi.advanceTimersByTime(250) })
    expect(result.current.error).toBe("network")

    act(() => { result.current.toggle() })
    expect(result.current.isRecording).toBe(true)
    act(() => { latest().onerror?.({ error: "network" }) })
    act(() => { vi.advanceTimersByTime(250) })
    expect(recognitions.length).toBe(4)
    expect(result.current.isRecording).toBe(true)
  })

  it("retries language-not-supported with en-US once, then fails", async () => {
    vi.useFakeTimers()
    Object.defineProperty(navigator, "language", {
      value: "fr-FR",
      configurable: true,
    })
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    expect(latest().lang).toBe("fr-FR")

    act(() => { latest().onerror?.({ error: "language-not-supported" }) })
    act(() => { vi.advanceTimersByTime(250) })
    expect(recognitions.length).toBe(2)
    expect(recognitions[1].lang).toBe("en-US")

    act(() => { latest().onerror?.({ error: "language-not-supported" }) })
    expect(result.current.error).toBe("language-not-supported")
    expect(result.current.isRecording).toBe(false)
  })

  it("ignores events from stale recognition instances", async () => {
    const useSpeechRecognition = await loadHook()
    const { result } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const first = latest()

    act(() => { result.current.stop() })
    act(() => { result.current.start() })
    const second = latest()
    expect(second).not.toBe(first)

    act(() => {
      first.onerror?.({ error: "audio-capture" })
      first.onresult?.({ results: [spoken(true, "stale")] })
      first.onend?.()
    })

    expect(result.current.isRecording).toBe(true)
    expect(result.current.error).toBeNull()
    expect(result.current.transcript).toBe("")
    expect(second.abort).not.toHaveBeenCalled()
  })

  it("cleans up on unmount and cancels pending restarts", async () => {
    vi.useFakeTimers()
    const useSpeechRecognition = await loadHook()
    const { result, unmount } = renderHook(() => useSpeechRecognition())

    act(() => { result.current.start() })
    const rec = latest()
    act(() => {
      rec.onstart?.()
      rec.onend?.()
    })

    unmount()
    act(() => { vi.advanceTimersByTime(1_000) })

    expect(recognitions.length).toBe(1)
    expect(rec.stop).toHaveBeenCalled()
  })
})
