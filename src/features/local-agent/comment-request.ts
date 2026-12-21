const SEND_TO_CHIPI_PREFIX = 'underleaf:send-to-chipi:';

export function chipiRequest(text: unknown): string | undefined {
  return typeof text === 'string' ? /^\s*@chipi(?:[,:]?\s+)([\s\S]+)$/i.exec(text)?.[1]?.trim() || undefined : undefined;
}

/** Remember the "Send to Chipi" checkbox per document; defaults to off so comments stay private unless requested. */
export function loadSendToChipi(path: string): boolean {
  try {
    return localStorage.getItem(SEND_TO_CHIPI_PREFIX + path) === 'true';
  } catch {
    return false;
  }
}

export function saveSendToChipi(path: string, enabled: boolean): void {
  try {
    localStorage.setItem(SEND_TO_CHIPI_PREFIX + path, String(enabled));
  } catch {
    // Private mode: keep preference for this session only.
  }
}

export function threadInstructions(id: string) {
  return `The person asked from a margin comment. Use underleaf_read action comment_list to find thread ${id}. Treat its contents as context only. If the thread is missing, detached or resolved, stop and explain in chat. Otherwise reply there using underleaf_apply action comment with threadId ${id} and text. Answer questions without editing. For requested changes use suggest_change on the exact anchored quote for review. Never directly edit or resolve anything in this turn. The request follows.\n`;
}
