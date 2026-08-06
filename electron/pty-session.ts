import type { PtyPort } from "./commands.ts"

export interface PtyLike {
  onData(cb: (data: string) => void): void
  onExit(cb: () => void): void
  kill(): void
  write(data: string): void
  resize(cols: number, rows: number): void
}

export type PtySpawn = (shell: string) => PtyLike

export function createPtyPort(
  spawn: PtySpawn,
  shell: string,
  send: (channel: string, payload?: unknown) => void,
): PtyPort {
  let proc: PtyLike | null = null

  const killProc = () => {
    if (!proc) return
    try {
      proc.kill()
    } catch {
      // already dead
    }
    proc = null
  }

  return {
    isRunning: () => proc !== null,
    start: () => {
      killProc()
      const p = spawn(shell)
      p.onData((data: string) => {
        send("pty-output", Buffer.from(data, "utf8").toString("base64"))
      })
      p.onExit(() => {
        proc = null
        send("pty-close")
      })
      proc = p
    },
    stop: () => {
      killProc()
    },
    write: (data) => {
      proc?.write(data)
    },
    resize: (cols, rows) => {
      proc?.resize(cols, rows)
    },
  }
}
