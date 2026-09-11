import { describe, expect, it, vi } from "vitest"
import { createBrowserSpeechRecognizer } from "./speech-recognizer"

describe("speech recognizer adapter", () => {
  it("uses a null adapter when the browser API is unavailable", () => {
    const recognizer = createBrowserSpeechRecognizer({})
    const onError = vi.fn()
    recognizer.start({ onStart: vi.fn(), onResult: vi.fn(), onError, onEnd: vi.fn() })
    expect(recognizer.supported).toBe(false)
    expect(onError).toHaveBeenCalledWith("unsupported")
  })

  it("adapts native results without exposing browser event objects", () => {
    let native: any
    const recognizer = createBrowserSpeechRecognizer({
      SpeechRecognition: class {
        continuous = false
        interimResults = false
        lang = ""
        onstart: (() => void) | null = null
        onresult: ((event: any) => void) | null = null
        onerror: ((event: any) => void) | null = null
        onend: (() => void) | null = null
        start = vi.fn(() => { native = this; this.onstart?.() })
        stop = vi.fn()
        abort = vi.fn()
      } as any,
    })
    const onResult = vi.fn()
    const callbacks = { onStart: vi.fn(), onResult, onError: vi.fn(), onEnd: vi.fn() }
    recognizer.start(callbacks, "en-IN")
    native.onresult?.({ resultIndex: 0, results: [
      { isFinal: true, 0: { transcript: "hello" } },
      { isFinal: false, 0: { transcript: "there" } },
    ] })
    expect(callbacks.onStart).toHaveBeenCalledOnce()
    expect(onResult).toHaveBeenCalledWith({ finalTranscript: "hello", interimTranscript: "there" })
    expect(native.lang).toBe("en-IN")
  })
})
