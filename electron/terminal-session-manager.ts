export interface ManagedPty {
  onData(cb: (data: string) => void): void
  onExit(cb: () => void): void
  kill(): void
  write(data: string): void
  resize(cols: number, rows: number): void
}

export type TerminalSessionKey = `${string}:${string}`

export interface TerminalSessionManagerOptions {
  spawn(shell: string): ManagedPty
  maxBufferBytes?: number
  onOutput?: (key: TerminalSessionKey, data: string) => void
  onClose?: (key: TerminalSessionKey) => void
}

export interface TerminalSessionManager {
  start(key: TerminalSessionKey, shell: string): void
  stop(key: TerminalSessionKey): void
  dispose(key: TerminalSessionKey): void
  disposeAll(): void
  isRunning(key: TerminalSessionKey): boolean
  write(key: TerminalSessionKey, data: string): void
  resize(key: TerminalSessionKey, cols: number, rows: number): void
  bufferedOutput(key: TerminalSessionKey): string
}

interface Session {
  proc: ManagedPty
  output: string
  closed: boolean
}

/**
 * Owns PTYs by window/document identity. A stale PTY exit cannot close a
 * replacement session, and every session emits at most one close event.
 */
export function createTerminalSessionManager(
  options: TerminalSessionManagerOptions,
): TerminalSessionManager {
  const maxBufferBytes = Math.max(1024, Math.floor(options.maxBufferBytes ?? 256 * 1024))
  const sessions = new Map<TerminalSessionKey, Session>()

  const close = (key: TerminalSessionKey, session: Session) => {
    if (session.closed) return
    session.closed = true
    if (sessions.get(key) === session) sessions.delete(key)
    try {
      session.proc.kill()
    } catch {
      // A PTY that has already exited is closed enough for our purposes.
    }
    options.onClose?.(key)
  }

  return {
    start: (key, shell) => {
      const previous = sessions.get(key)
      if (previous) close(key, previous)
      const session: Session = { proc: options.spawn(shell), output: "", closed: false }
      sessions.set(key, session)
      session.proc.onData((data) => {
        if (session.closed || sessions.get(key) !== session) return
        session.output = (session.output + data).slice(-maxBufferBytes)
        options.onOutput?.(key, data)
      })
      session.proc.onExit(() => {
        // The process may exit after this key has already been replaced.
        if (sessions.get(key) !== session) return
        close(key, session)
      })
    },
    stop: (key) => {
      const session = sessions.get(key)
      if (session) close(key, session)
    },
    dispose: (key) => {
      const session = sessions.get(key)
      if (session) close(key, session)
    },
    disposeAll: () => {
      for (const [key, session] of [...sessions]) close(key, session)
    },
    isRunning: (key) => sessions.has(key),
    write: (key, data) => sessions.get(key)?.proc.write(data),
    resize: (key, cols, rows) => sessions.get(key)?.proc.resize(cols, rows),
    bufferedOutput: (key) => sessions.get(key)?.output ?? "",
  }
}
