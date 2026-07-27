import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act } from "@testing-library/react"

beforeEach(() => {
  const MockCtor = vi.fn(() => ({
    continuous: false,
    interimResults: false,
    lang: "",
    onresult: null,
    onerror: null,
    onend: null,
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
  }))
  ;(globalThis as any).webkitSpeechRecognition = MockCtor
})

describe("debug", () => {
  it("start sets isRecording", async () => {
    const { useSpeechRecognition } = await import("./use-speech-recognition")
    
    // Check the window property
    console.log("webkitSpeechRecognition before hook:", typeof (window as any).webkitSpeechRecognition)
    
    const { result, rerender } = renderHook(() => useSpeechRecognition())
    
    console.log("isSupported:", result.current.isSupported)
    
    act(() => { 
      console.log("calling start...")
      result.current.start() 
      console.log("start returned")
    })
    
    console.log("after act, isRecording:", result.current.isRecording)
    console.log("after act, isSupported:", result.current.isSupported)
    
    rerender()
    console.log("after rerender, isRecording:", result.current.isRecording)
    
    await vi.waitFor(() => {
      if (!result.current.isRecording) throw new Error("not yet")
    })
    expect(result.current.isRecording).toBe(true)
  })
})
