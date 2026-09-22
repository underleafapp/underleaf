/**
 * Convert agent transport failures into messages that are safe to show in the
 * transcript. Provider responses, database errors, and stack traces must stay
 * in telemetry; the browser only needs a recovery action.
 */
export function friendlyAgentError(
  code: string | undefined,
  _message?: string,
  status?: number,
): string {
  if (code === "ACCOUNT_REQUIRED" || status === 401) return "Sign in to use the AI agent."
  if (code === "SESSION_BUSY" || status === 409) return "This chat is still finishing another turn. You can queue one message below."
  if (code === "BUDGET_EXHAUSTED" || status === 402) return "Your AI usage limit has been reached. Please try again later."
  if (code === "DOCUMENT_CONFLICT" || code === "STALE_DOCUMENT") return "The document changed while the agent was working. Review the result before trying again."
  if (code === "TURN_STATE_UNAVAILABLE" || code === "STREAM_INTERRUPTED") return "The agent connection was interrupted. Your message is preserved; retry when ready."
  if (code === "MODEL_TIMEOUT") return "The AI provider timed out. Your message is preserved; retry when ready."
  if (code === "MODEL_UNAVAILABLE") return "The AI provider is temporarily unavailable. Your message is preserved; retry when ready."
  if (code === "FINAL_COMPILE_FAILED") return "PDF compilation failed. Your AI edits were saved; retry compilation when ready."
  if (code === "SNAPSHOT_VERIFICATION_FAILED") return "The AI result could not be verified after it was applied. Reload the turn to retry."
  if (code === "STAGED_SNAPSHOT_INVALID") return "The AI returned an invalid document snapshot. Reload the turn to retry."
  if (code === "CONFLICT_ACKNOWLEDGEMENT_FAILED") return "Your edits were saved, but the turn could not be acknowledged. Reload the turn to retry."
  if (code === "SNAPSHOT_SAVE_FAILED") return "Failed to save the AI changes. Your edits remain in the editor. Reload the turn to retry."
  if (code === "SNAPSHOT_COMMIT_FAILED") return "Could not apply the AI changes. Reopen this conversation to retry."
  if (code === "ACKNOWLEDGEMENT_FAILED") return "Your edits were saved, but the turn could not be completed. Reload the turn to retry."
  if (code === "DRAFT_SAVE_FAILED") return "Your document could not be saved before the AI turn. Retry when saving is available."
  if (code === "REQUEST_FAILED") return "The agent request failed. Your message is preserved; retry when ready."
  if (status !== undefined && status >= 500) return "The AI agent is temporarily unavailable. Your message is preserved; retry when ready."
  return status ? `The agent request failed (${status}).` : "The agent request failed. Your message is preserved; retry when ready."
}

/** Keep upload and browser exceptions out of the composer UI. */
export function friendlyUploadError(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") return "upload cancelled. select it again to retry."
  return "upload failed. select it again to retry."
}
