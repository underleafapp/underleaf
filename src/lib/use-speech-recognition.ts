import { useState, useRef, useCallback, useEffect } from "react"

interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string
  message?: string
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: SpeechRecognitionEvent) => void) | null
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognition
    webkitSpeechRecognition?: new () => SpeechRecognition
  }
}

function getSpeechRecognition(): SpeechRecognition | null {
  if (typeof window === "undefined") return null
  const SpeechRecognitionAPI =
    window.SpeechRecognition || window.webkitSpeechRecognition
  return SpeechRecognitionAPI ? new SpeechRecognitionAPI() : null
}

export function useSpeechRecognition() {
  const [isSupported] = useState(() => getSpeechRecognition() !== null)
  const [isRecording, setIsRecording] = useState(false)
  const [transcript, setTranscript] = useState("")
  const [interimTranscript, setInterimTranscript] = useState("")
  const [error, setError] = useState<string | null>(null)

  const recognitionRef = useRef<SpeechRecognition | null>(null)
  const isRecordingRef = useRef(false)

  const stop = useCallback(() => {
    const recognition = recognitionRef.current
    if (recognition) {
      isRecordingRef.current = false
      recognition.onend = null
      recognition.stop()
      recognition.abort()
    }
    setIsRecording(false)
  }, [])

  const start = useCallback(() => {
    if (!isSupported) return
    setError(null)

    const recognition = getSpeechRecognition()
    if (!recognition) {
      setError("unsupported")
      return
    }

    recognitionRef.current = recognition
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = "en-US"

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let finalTranscript = ""
      let interimTranscript = ""

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalTranscript += result[0].transcript
        } else {
          interimTranscript += result[0].transcript
        }
      }

      if (finalTranscript) {
        setTranscript((prev) => prev + (prev && !prev.endsWith(" ") ? " " : "") + finalTranscript)
      }
      setInterimTranscript(interimTranscript)
    }

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === "aborted") return
      if (event.error === "no-speech") return

      if (event.error === "not-allowed") {
        setError("not-allowed")
      } else {
        setError(event.error)
      }

      if (event.error !== "aborted") {
        isRecordingRef.current = false
        setIsRecording(false)
      }
    }

    recognition.onend = () => {
      if (isRecordingRef.current) {
        try {
          recognition.start()
        } catch {
          isRecordingRef.current = false
          setIsRecording(false)
        }
      } else {
        setIsRecording(false)
      }
    }

    isRecordingRef.current = true
    setIsRecording(true)
    setInterimTranscript("")

    try {
      recognition.start()
    } catch {
      isRecordingRef.current = false
      setIsRecording(false)
    }
  }, [isSupported])

  const toggle = useCallback(() => {
    if (isRecordingRef.current) {
      stop()
    } else {
      start()
    }
  }, [start, stop])

  const resetTranscript = useCallback(() => {
    setTranscript("")
    setInterimTranscript("")
    setError(null)
  }, [])

  useEffect(() => {
    return () => {
      stop()
    }
  }, [stop])

  return {
    isSupported,
    isRecording,
    transcript,
    interimTranscript,
    error,
    start,
    stop,
    toggle,
    resetTranscript,
  }
}
