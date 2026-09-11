export const MAX_COMPOSER_CHARS = 100_000

export interface ComposerState {
  input: string
  dictationBase: string
  dictationActive: boolean
  dictationPaused: boolean
}

export interface ComposerAttachment {
  id: string
  filename: string
  preview: string
  contentType: string
}

export interface ComposerSubmission {
  message: string
  attachments?: ComposerAttachment[]
}

export type ComposerAction =
  | { type: "set-input"; value: string }
  | { type: "begin-dictation"; base: string }
  | { type: "pause-dictation" }
  | { type: "stop-dictation" }
  | { type: "reset" }

export function createComposerState(input = ""): ComposerState {
  return {
    input: input.slice(0, MAX_COMPOSER_CHARS),
    dictationBase: "",
    dictationActive: false,
    dictationPaused: false,
  }
}

export function joinWithSpace(...values: string[]): string {
  const parts = values.filter((value) => value.trim().length > 0).map((value) => value.trim())
  return parts.join(" ")
}

export function composeDictationPreview(
  state: Pick<ComposerState, "dictationBase">,
  transcript: string,
  interimTranscript: string,
): string {
  return joinWithSpace(state.dictationBase, transcript, interimTranscript).slice(0, MAX_COMPOSER_CHARS)
}

/** Build the one command shape accepted by the chat transport. */
export function createSubmissionCommand(
  input: string,
  attachments: readonly ComposerAttachment[],
): ComposerSubmission | null {
  const normalizedAttachments = attachments.filter((attachment) => (
    attachment.id.trim().length > 0
      && attachment.filename.trim().length > 0
      && attachment.preview.trim().length > 0
      && attachment.contentType.trim().length > 0
  ))
  let message = input.trim().slice(0, MAX_COMPOSER_CHARS)
  if (!message && normalizedAttachments.length === 0) return null
  if (!message) {
    message = normalizedAttachments.every((attachment) => attachment.contentType.startsWith("image/"))
      ? "Please review the attached image."
      : "Please review the attached file."
  }
  return {
    message: message.slice(0, MAX_COMPOSER_CHARS),
    ...(normalizedAttachments.length > 0 ? { attachments: [...normalizedAttachments] } : {}),
  }
}

export function composerReducer(state: ComposerState, action: ComposerAction): ComposerState {
  switch (action.type) {
    case "set-input":
      return { ...state, input: action.value.slice(0, MAX_COMPOSER_CHARS) }
    case "begin-dictation":
      return {
        ...state,
        dictationBase: action.base,
        dictationActive: true,
        dictationPaused: false,
      }
    case "pause-dictation":
      return { ...state, dictationPaused: true }
    case "stop-dictation":
      return {
        ...state,
        dictationBase: "",
        dictationActive: false,
        dictationPaused: false,
      }
    case "reset":
      return createComposerState()
  }
}
