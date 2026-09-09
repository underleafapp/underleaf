import { describe, it, expect, vi, type Mock } from "vitest"
import { createPtyPort, type PtyLike } from "./pty-session.ts"

interface PtyMock extends PtyLike {
  onData: Mock
  onExit: Mock
  kill: Mock
  write: Mock
  resize: Mock
}

function makePty(): PtyMock {
  return {
    onData: vi.fn(),
    onExit: vi.fn(),
    kill: vi.fn(),
    write: vi.fn(),
    resize: vi.fn(),
  }
}

function makePort() {
  const spawn = vi.fn()
  const send = vi.fn()
  const port = createPtyPort(spawn as unknown as (shell: string) => PtyLike, "/bin/zsh", send)
  return { spawn, send, port }
}

describe("createPtyPort", () => {
  it("is not running before start", () => {
    const { port } = makePort()
    expect(port.isRunning()).toBe(false)
  })

  it("start spawns the shell and marks the port running", () => {
    const { spawn, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    expect(spawn).toHaveBeenCalledWith("/bin/zsh")
    expect(pty.onData).toHaveBeenCalled()
    expect(pty.onExit).toHaveBeenCalled()
    expect(port.isRunning()).toBe(true)
  })

  it("base64-encodes pty output before sending it to the renderer", () => {
    const { spawn, send, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    const dataHandler = pty.onData.mock.calls[0][0]
    dataHandler("hello\n")
    expect(send).toHaveBeenCalledWith("pty-output", Buffer.from("hello\n", "utf8").toString("base64"))
    expect(send.mock.calls[0][1]).toBe("aGVsbG8K")
  })

  it("sends pty-close and clears state on exit", () => {
    const { spawn, send, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    const exitHandler = pty.onExit.mock.calls[0][0]
    exitHandler()
    expect(send).toHaveBeenCalledWith("pty-close")
    expect(port.isRunning()).toBe(false)
  })

  it("kills the previous process when started twice", () => {
    const { spawn, port } = makePort()
    const first = makePty()
    const second = makePty()
    spawn.mockReturnValueOnce(first).mockReturnValueOnce(second)
    port.start()
    port.start()
    expect(first.kill).toHaveBeenCalledTimes(1)
    expect(port.isRunning()).toBe(true)
  })

  it("does not let a replaced terminal's late exit clear its replacement", () => {
    const { spawn, send, port } = makePort()
    const first = makePty()
    const second = makePty()
    spawn.mockReturnValueOnce(first).mockReturnValueOnce(second)

    port.start()
    port.start()
    first.onExit.mock.calls[0][0]()

    expect(port.isRunning()).toBe(true)
    expect(send).not.toHaveBeenCalledWith("pty-close")
    port.write("echo still-live\n")
    expect(second.write).toHaveBeenCalledWith("echo still-live\n")
  })

  it("ignores late output from a replaced terminal", () => {
    const { spawn, send, port } = makePort()
    const first = makePty()
    const second = makePty()
    spawn.mockReturnValueOnce(first).mockReturnValueOnce(second)

    port.start()
    port.start()
    first.onData.mock.calls[0][0]("stale output")
    second.onData.mock.calls[0][0]("current output")

    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith("pty-output", Buffer.from("current output", "utf8").toString("base64"))
  })

  it("tolerates kill failures", () => {
    const { spawn, port } = makePort()
    const pty = makePty()
    pty.kill.mockImplementation(() => {
      throw new Error("already dead")
    })
    spawn.mockReturnValue(pty)
    port.start()
    expect(() => port.start()).not.toThrow()
    expect(port.isRunning()).toBe(true)
  })

  it("stop kills the process and clears state", () => {
    const { spawn, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    port.stop()
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(port.isRunning()).toBe(false)
  })

  it("stop is a no-op when nothing is running", () => {
    const { port } = makePort()
    expect(() => port.stop()).not.toThrow()
  })

  it("write and resize delegate to the live process", () => {
    const { spawn, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    port.write("ls\n")
    port.resize(120, 40)
    expect(pty.write).toHaveBeenCalledWith("ls\n")
    expect(pty.resize).toHaveBeenCalledWith(120, 40)
  })

  it("write and resize are no-ops when nothing is running", () => {
    const { port } = makePort()
    expect(() => port.write("x")).not.toThrow()
    expect(() => port.resize(80, 24)).not.toThrow()
  })

  it("propagates spawn failures without leaving stale state", () => {
    const { spawn, port } = makePort()
    spawn.mockImplementation(() => {
      throw new Error("no shell")
    })
    expect(() => port.start()).toThrow("no shell")
    expect(port.isRunning()).toBe(false)
  })

  it("ignores an exit event after the terminal was explicitly stopped", () => {
    const { spawn, send, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    port.stop()
    const exitHandler = pty.onExit.mock.calls[0][0]
    exitHandler()
    expect(send).not.toHaveBeenCalled()
  })

  it("base64-encodes empty and unicode output", () => {
    const { spawn, send, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    const dataHandler = pty.onData.mock.calls[0][0]
    dataHandler("")
    expect(send).toHaveBeenCalledWith("pty-output", "")
    dataHandler("héllo ✓")
    expect(send).toHaveBeenCalledWith("pty-output", Buffer.from("héllo ✓", "utf8").toString("base64"))
  })

  it("ignores writes after the process exits", () => {
    const { spawn, port } = makePort()
    const pty = makePty()
    spawn.mockReturnValue(pty)
    port.start()
    const exitHandler = pty.onExit.mock.calls[0][0]
    exitHandler()
    expect(() => port.write("late")).not.toThrow()
    expect(pty.write).not.toHaveBeenCalledWith("late")
  })
})
