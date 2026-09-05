import { useCallback, useEffect, useRef, useState } from "react"

interface SpeechRecognitionAlternative {
  transcript: string
  confidence?: number
}

interface SpeechRecognitionResult {
  isFinal: boolean
  0?: SpeechRecognitionAlternative
}

interface SpeechRecognitionResultList {
  length: number
  [index: number]: SpeechRecognitionResult
}

interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList
  resultIndex?: number
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string
  message?: string
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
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

// How long the mic may stay silent (no results at all) before we give up on
// the current dictation session. Guards against the mic being left hot
// indefinitely when the browser keeps silently restarting recognition.
const NO_SPEECH_SILENCE_MS = 30_000
// How often the silence watchdog wakes up while listening.
const WATCHDOG_INTERVAL_MS = 5_000
// Transient errors (network) are retried once before surfacing an error.
const TRANSIENT_RETRY_LIMIT = 1
// Delay before restarting a session that ended unexpectedly (avoids tight
// start/stop loops on buggy engines).
const RESTART_DELAY_MS = 250

function getSpeechRecognition(): SpeechRecognition | null {
  if (typeof window === "undefined") return null
  const SpeechRecognitionAPI =
    window.SpeechRecognition || window.webkitSpeechRecognition
  return SpeechRecognitionAPI ? new SpeechRecognitionAPI() : null
}

function isSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
}

function getDefaultLang(): string {
  if (typeof navigator === "undefined") return "en-US"
  return navigator.language || "en-US"
}

function joinWithSpace(prev: string, next: string): string {
  if (!next) return prev
  if (!prev) return next
  return prev + (prev.endsWith(" ") ? "" : " ") + next
}

export function useSpeechRecognition() {
  const [isSupported] = useState(isSpeechRecognitionSupported)
  const [isRecording, setIsRecording] = useState(false)
  const [transcript, setTranscript] = useState("")
  const [interimTranscript, setInterimTranscript] = useState("")
  const [error, setError] = useState<string | null>(null)

  // The recognizer currently owned by this session. Handlers capture their own
  // instance and bail out when it is no longer current, so a stale instance
  // can never interfere with a newer session.
  const recognitionRef = useRef<SpeechRecognition | null>(null)
  // Whether the user wants to keep listening (restart after `onend`).
  const isListeningRef = useRef(false)
  // Whether a recognition session has been started and not yet ended.
  const activeRef = useRef(false)
  // Whether the current session hit a fatal error (no further restarts).
  const fatalRef = useRef(false)
  // Highest index of a final result already folded into `transcript`.
  const lastFinalResultIndexRef = useRef(-1)
  // Last time any (final or interim) utterance arrived. Used by the silence
  // watchdog to auto-stop dictation that produced nothing.
  const lastUtteranceAtRef = useRef(Date.now())
  // Retry budget for transient errors within one user-initiated session.
  const transientRetriesRef = useRef(0)
  // Set once when we retry with a forced `en-US` locale.
  const forcedEnRef = useRef(false)
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const clearScheduledRestart = () => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }

  const stopWatchdog = () => {
    if (watchdogRef.current !== null) {
      clearInterval(watchdogRef.current)
      watchdogRef.current = null
    }
  }

  const fail = useCallback((code: string) => {
    isListeningRef.current = false
    fatalRef.current = true
    clearScheduledRestart()
    stopWatchdog()
    const rec = recognitionRef.current
    recognitionRef.current = null
    if (rec) {
      try {
        rec.stop()
      } catch {
        // Session already ended; nothing to stop.
      }
      try {
        rec.abort()
      } catch {
        // Session already ended; nothing to abort.
      }
    }
    activeRef.current = false
    setError(code)
    setIsRecording(false)
  }, [])

  const beginSession = useCallback((lang?: string) => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null
        recognitionRef.current.onerror = null
        recognitionRef.current.onend = null
        recognitionRef.current.abort()
      } catch {}
      recognitionRef.current = null
    }

    const rec = getSpeechRecognition()
    if (!rec) {
      isListeningRef.current = false
      fatalRef.current = true
      stopWatchdog()
      setError("unsupported")
      setIsRecording(false)
      return
    }

    const useLang = lang ?? (forcedEnRef.current ? "en-US" : getDefaultLang())
    rec.lang = useLang
    rec.continuous = true
    rec.interimResults = true

    rec.onstart = () => {
      if (recognitionRef.current !== rec) return
      activeRef.current = true
      lastFinalResultIndexRef.current = -1
    }

    rec.onresult = (event: SpeechRecognitionEvent) => {
      if (recognitionRef.current !== rec) return

      const results = event.results
      if (!results || results.length === 0) return

      const fromIndex =
        typeof event.resultIndex === "number" && Number.isFinite(event.resultIndex)
          ? Math.min(Math.max(event.resultIndex, 0), results.length - 1)
          : 0

      let finalDelta = ""
      let interim = ""

      for (let i = fromIndex; i < results.length; i++) {
        const result = results[i]
        const text = result[0]?.transcript ?? ""
        if (!text) continue
        if (result.isFinal) {
          // The results list is cumulative within a session: only consume
          // finals we have not folded in yet. Skipping already-consumed
          // indexes also protects against engines that replay the list with
          // a stale `resultIndex`.
          if (i <= lastFinalResultIndexRef.current) continue
          lastFinalResultIndexRef.current = i
          finalDelta = joinWithSpace(finalDelta, text)
        } else {
          interim = joinWithSpace(interim, text)
        }
      }

      if (finalDelta) {
        lastUtteranceAtRef.current = Date.now()
        setTranscript((prev) => joinWithSpace(prev, finalDelta))
      }
      if (interim) {
        lastUtteranceAtRef.current = Date.now()
      }
      setInterimTranscript(interim)
    }

    rec.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (recognitionRef.current !== rec) return

      switch (event.error) {
        case "aborted":
          return
        case "no-speech":
          // `no-speech` alone is not fatal (it is followed by `onend`), but if
          // the session has been completely silent for a while, give up.
          if (Date.now() - lastUtteranceAtRef.current >= NO_SPEECH_SILENCE_MS) {
            fail("no-speech")
          }
          return
        case "not-allowed":
          fail("not-allowed")
          return
        case "service-not-allowed":
          fail("service-not-allowed")
          return
        case "audio-capture":
          fail("audio-capture")
          return
        case "language-not-supported":
          if (!forcedEnRef.current) {
            forcedEnRef.current = true
            scheduleRestart(rec, "en-US")
          } else {
            fail("language-not-supported")
          }
          return
        case "network":
          if (transientRetriesRef.current < TRANSIENT_RETRY_LIMIT) {
            transientRetriesRef.current++
            scheduleRestart(rec)
          } else {
            fail("network")
          }
          return
        default:
          fail(event.error || "unknown")
      }
    }

    rec.onend = () => {
      if (recognitionRef.current !== rec) return
      activeRef.current = false
      if (isListeningRef.current && !fatalRef.current) {
        if (Date.now() - lastUtteranceAtRef.current >= NO_SPEECH_SILENCE_MS) {
          clearScheduledRestart()
          fail("no-speech")
        } else if (restartTimerRef.current === null) {
          scheduleRestart(rec)
        }
      } else {
        clearScheduledRestart()
        setIsRecording(false)
      }
    }

    recognitionRef.current = rec
    activeRef.current = false
    isListeningRef.current = true
    fatalRef.current = false
    lastFinalResultIndexRef.current = -1
    setError(null)
    setInterimTranscript("")

    try {
      rec.start()
      setIsRecording(true)
    } catch {
      if (recognitionRef.current === rec) recognitionRef.current = null
      activeRef.current = false
      isListeningRef.current = false
      fatalRef.current = true
      stopWatchdog()
      setIsRecording(false)
      setError("start-failed")
    }
  }, [])

  const scheduleRestart = useCallback(
    (rec: SpeechRecognition, lang?: string) => {
      if (restartTimerRef.current !== null) return
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null
        if (!isListeningRef.current || fatalRef.current) return
        if (recognitionRef.current !== rec) return
        beginSession(lang)
      }, RESTART_DELAY_MS)
    },
    [beginSession],
  )

  const start = useCallback(() => {
    if (!isSupported) {
      setError("unsupported")
      return
    }
    if (isListeningRef.current) return
    clearScheduledRestart()
    fatalRef.current = false
    forcedEnRef.current = false
    transientRetriesRef.current = 0
    lastUtteranceAtRef.current = Date.now()
    stopWatchdog()
    watchdogRef.current = setInterval(() => {
      if (
        isListeningRef.current &&
        !fatalRef.current &&
        Date.now() - lastUtteranceAtRef.current >= NO_SPEECH_SILENCE_MS
      ) {
        fail("no-speech")
      }
    }, WATCHDOG_INTERVAL_MS)
    beginSession()
  }, [isSupported, beginSession])

  const stop = useCallback(() => {
    isListeningRef.current = false
    clearScheduledRestart()
    stopWatchdog()
    const rec = recognitionRef.current
    activeRef.current = false
    if (rec) {
      try {
        // `stop()` flushes final results; keep the reference so a final
        // `onresult` (and the trailing `onend`) are still accepted.
        rec.stop()
      } catch {
        // Session never started or already ended.
      }
    }
    setIsRecording(false)
    setInterimTranscript("")
  }, [])

  const toggle = useCallback(() => {
    if (isListeningRef.current) {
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

  // `stop` is stable (all inputs are refs/stable setters), so a `[]`-deps
  // effect is safe here — the cleanup runs only on unmount, never on
  // re-render.
  const stopRef = useRef(stop)
  stopRef.current = stop

  useEffect(() => {
    return () => {
      stopRef.current()
    }
  }, [])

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
