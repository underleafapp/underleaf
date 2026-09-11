export type SpeechErrorCode =
  | "not-allowed"
  | "audio-capture"
  | "network"
  | "no-speech"
  | "language-not-supported"
  | "service-not-allowed"
  | "start-failed"
  | "unsupported"
  | string

export interface SpeechResult {
  finalTranscript: string
  interimTranscript: string
}

export interface SpeechRecognizerCallbacks {
  onStart: () => void
  onResult: (result: SpeechResult) => void
  onError: (error: SpeechErrorCode) => void
  onEnd: () => void
}

export interface SpeechRecognizer {
  readonly supported: boolean
  start: (callbacks: SpeechRecognizerCallbacks, language?: string) => void
  stop: () => void
  abort: () => void
}

interface NativeAlternative {
  transcript: string
}

interface NativeResult {
  isFinal: boolean
  0?: NativeAlternative
}

interface NativeResultList {
  length: number
  [index: number]: NativeResult
}

interface NativeResultEvent {
  results: NativeResultList
  resultIndex?: number
}

interface NativeErrorEvent {
  error: string
}

interface NativeRecognizer {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onresult: ((event: NativeResultEvent) => void) | null
  onerror: ((event: NativeErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export interface SpeechRecognitionScope {
  SpeechRecognition?: new () => NativeRecognizer
  webkitSpeechRecognition?: new () => NativeRecognizer
}

function joinWithSpace(previous: string, next: string): string {
  if (!next) return previous
  if (!previous) return next
  return previous + (previous.endsWith(" ") ? "" : " ") + next
}

function createNullSpeechRecognizer(): SpeechRecognizer {
  return {
    supported: false,
    start: (callbacks) => callbacks.onError("unsupported"),
    stop: () => undefined,
    abort: () => undefined,
  }
}

/** Browser API adapter. The port keeps browser globals out of lifecycle tests. */
export function createBrowserSpeechRecognizer(scope?: SpeechRecognitionScope): SpeechRecognizer {
  const source: SpeechRecognitionScope | undefined = scope ?? (typeof window === "undefined" ? undefined : window as unknown as SpeechRecognitionScope)
  const Recognition = source?.SpeechRecognition ?? source?.webkitSpeechRecognition
  if (!Recognition) return createNullSpeechRecognizer()

  let recognition: NativeRecognizer | null = null
  let callbacks: SpeechRecognizerCallbacks | null = null

  return {
    supported: true,
    start(nextCallbacks, language = "en-US") {
      callbacks = nextCallbacks
      const current = new Recognition()
      recognition = current
      current.continuous = true
      current.interimResults = true
      current.lang = language
      current.onstart = () => {
        if (recognition === current) callbacks?.onStart()
      }
      current.onresult = (event) => {
        if (recognition !== current) return
        const fromIndex = typeof event.resultIndex === "number" && Number.isFinite(event.resultIndex)
          ? Math.max(0, Math.min(event.resultIndex, event.results.length - 1))
          : 0
        let finalTranscript = ""
        let interimTranscript = ""
        for (let index = fromIndex; index < event.results.length; index++) {
          const text = event.results[index]?.[0]?.transcript ?? ""
          if (!text) continue
          if (event.results[index]?.isFinal) finalTranscript = joinWithSpace(finalTranscript, text)
          else interimTranscript = joinWithSpace(interimTranscript, text)
        }
        callbacks?.onResult({ finalTranscript, interimTranscript })
      }
      current.onerror = (event) => {
        if (recognition === current) callbacks?.onError(event.error || "unknown")
      }
      current.onend = () => {
        if (recognition === current) callbacks?.onEnd()
      }
      try {
        current.start()
      } catch {
        if (recognition === current) callbacks?.onError("start-failed")
      }
    },
    stop() {
      try { recognition?.stop() } catch { /* already stopped */ }
    },
    abort() {
      try { recognition?.abort() } catch { /* already stopped */ }
      recognition = null
      callbacks = null
    },
  }
}
