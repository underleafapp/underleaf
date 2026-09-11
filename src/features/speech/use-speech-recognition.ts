import { useSpeechRecognition as useLegacySpeechRecognition } from "@/lib/use-speech-recognition"

/**
 * Compatibility hook for the composer. The browser lifecycle is exposed as
 * a port in speech-recognizer.ts; keeping this facade on the mature hook
 * preserves the existing restart, silence-watchdog, and retry behavior while
 * callers migrate incrementally.
 */
export function useComposerSpeechRecognition() {
  return useLegacySpeechRecognition()
}
