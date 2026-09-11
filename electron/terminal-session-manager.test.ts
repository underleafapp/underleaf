import { describe, expect, it, vi } from "vitest"
import { createTerminalSessionManager, type ManagedPty } from "./terminal-session-manager.ts"

function pty() {
  let data = (_value: string) => {}
  let exit = () => {}
  const value: ManagedPty & { emitData(value: string): void; emitExit(): void } = {
    onData: (cb) => { data = cb },
    onExit: (cb) => { exit = cb },
    kill: vi.fn(),
    write: vi.fn(),
    resize: vi.fn(),
    emitData: (value) => data(value),
    emitExit: () => exit(),
  }
  return value
}

describe("terminal session manager", () => {
  it("isolates sessions and disposes each PTY once", () => {
    const first = pty()
    const second = pty()
    const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
    const onClose = vi.fn()
    const manager = createTerminalSessionManager({ spawn, onClose })
    manager.start("window-a:doc-a", "/bin/zsh")
    manager.start("window-b:doc-b", "/bin/zsh")
    manager.write("window-a:doc-a", "pwd")
    manager.resize("window-b:doc-b", 100, 30)
    expect(first.write).toHaveBeenCalledWith("pwd")
    expect(second.resize).toHaveBeenCalledWith(100, 30)
    manager.disposeAll()
    manager.disposeAll()
    expect(first.kill).toHaveBeenCalledOnce()
    expect(second.kill).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it("ignores a stale exit and bounds output history", () => {
    const first = pty()
    const second = pty()
    const onClose = vi.fn()
    const manager = createTerminalSessionManager({
      spawn: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second),
      maxBufferBytes: 1024,
      onClose,
    })
    manager.start("window:doc", "/bin/zsh")
    manager.start("window:doc", "/bin/zsh")
    first.emitExit()
    second.emitData("x".repeat(2_000))
    expect(manager.isRunning("window:doc")).toBe(true)
    expect(manager.bufferedOutput("window:doc")).toHaveLength(1024)
    second.emitExit()
    expect(manager.isRunning("window:doc")).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
