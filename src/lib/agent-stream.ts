import { safeParseAgentEvent, type AgentEvent } from "@/contracts/agent/protocol"

/** A parsed Server-Sent Event record. */
export interface SseRecord {
  event?: string
  data: string
  id?: string
  retry?: number
}

/**
 * Incremental SSE parser.
 *
 * Fetch readers are allowed to split a UTF-8 sequence, a line, or an event at
 * any byte boundary. This parser deliberately knows nothing about the fetch
 * reader and can therefore be used with a worker, a mocked stream, or a
 * WebSocket adapter too. It implements the browser SSE line rules: CRLF,
 * LF, and CR separators, multiline data, comments, and final-buffer flush.
 */
export class SseParser {
  private buffer = ""
  private dataLines: string[] = []
  private eventName: string | undefined
  private eventId: string | undefined
  private retry: number | undefined

  feed(chunk: string): SseRecord[] {
    if (!chunk) return []
    this.buffer += chunk
    const records: SseRecord[] = []
    let lineStart = 0

    for (let index = 0; index < this.buffer.length; index += 1) {
      const character = this.buffer[index]
      if (character !== "\n" && character !== "\r") continue

      // A CR at the end of a chunk may be the first half of CRLF. Keep it in
      // the buffer until the next chunk arrives; otherwise that next LF would
      // look like an empty line and dispatch an event too early.
      if (character === "\r" && index === this.buffer.length - 1) break

      const line = this.buffer.slice(lineStart, index)
      // Treat CRLF as one separator. The next loop starts after LF.
      if (character === "\r" && this.buffer[index + 1] === "\n") index += 1
      this.consumeLine(line, records)
      lineStart = index + 1
    }

    this.buffer = this.buffer.slice(lineStart)
    return records
  }

  /** Flush an unterminated final line/event when the HTTP body reaches EOF. */
  flush(): SseRecord[] {
    const records: SseRecord[] = []
    if (this.buffer.length > 0) {
      // EOF makes a trailing CR a real line separator rather than an
      // incomplete CRLF pair.
      const finalLine = this.buffer.endsWith("\r") ? this.buffer.slice(0, -1) : this.buffer
      this.consumeLine(finalLine, records)
      this.buffer = ""
    }
    this.dispatch(records)
    return records
  }

  private consumeLine(line: string, records: SseRecord[]): void {
    if (line.length === 0) {
      this.dispatch(records)
      return
    }
    // A colon in column zero is a comment/heartbeat and is intentionally not
    // exposed to callers.
    if (line.startsWith(":")) return

    const separator = line.indexOf(":")
    const field = separator === -1 ? line : line.slice(0, separator)
    let value = separator === -1 ? "" : line.slice(separator + 1)
    if (value.startsWith(" ")) value = value.slice(1)

    switch (field) {
      case "data":
        this.dataLines.push(value)
        break
      case "event":
        this.eventName = value
        break
      case "id":
        // The SSE spec ignores an id containing NUL. It is not useful as an
        // application event id either, so drop that field conservatively.
        if (!value.includes("\0")) this.eventId = value
        break
      case "retry":
        if (/^\d+$/.test(value)) this.retry = Number(value)
        break
      default:
        // Unknown fields are permitted by SSE and must not break the stream.
        break
    }
  }

  private dispatch(records: SseRecord[]): void {
    if (this.dataLines.length === 0) {
      // Event metadata without data is discarded by the SSE algorithm.
      this.eventName = undefined
      this.eventId = undefined
      this.retry = undefined
      return
    }
    records.push({
      ...(this.eventName ? { event: this.eventName } : {}),
      data: this.dataLines.join("\n"),
      ...(this.eventId !== undefined ? { id: this.eventId } : {}),
      ...(this.retry !== undefined ? { retry: this.retry } : {}),
    })
    this.dataLines = []
    this.eventName = undefined
    this.eventId = undefined
    this.retry = undefined
  }
}

export type ClientAgentEvent = AgentEvent

/**
 * Parse and validate one `data:` payload. Strict Protocol Version 3 only.
 * Rejects missing, unversioned, or unsupported protocol events.
 */
export function decodeAgentEvent(data: string): AgentEvent | null {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  const parsed = safeParseAgentEvent(value)
  if (!parsed.success) return null
  return parsed.data
}
