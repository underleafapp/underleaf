import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, act } from "@testing-library/react"
import { TerminalPanel } from "./terminal-panel"
import { parseRunResult, type RunState } from "./run-result"

const { invokeMock, onMock, terminalInstances, desktopMock, themeState } = vi.hoisted(() => ({
  themeState: { resolvedTheme: 'light' },
  invokeMock: vi.fn().mockResolvedValue(undefined),
  onMock: vi.fn<(channel: string, callback: (payload: unknown) => void) => (() => void)>(() => () => {}),
  terminalInstances: [] as Array<{
    loadAddon: ReturnType<typeof vi.fn>
    open: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    write: ReturnType<typeof vi.fn>
    clear: ReturnType<typeof vi.fn>
    onData: ReturnType<typeof vi.fn>
    options: { theme?: unknown }
    cols: number
    rows: number
  }>,
  desktopMock: {
    terminal: {
      start: () => invokeMock("start_terminal"),
      stop: () => invokeMock("stop_terminal"),
      write: (data: string) => invokeMock("write_terminal", { data }),
      resize: (cols: number, rows: number) => invokeMock("resize_terminal", { cols, rows }),
    },
    events: {
      onPtyOutput: (callback: (payload: unknown) => void) => onMock("pty-output", callback),
      onPtyClose: (callback: () => void) => onMock("pty-close", callback),
      onRunOutput: (callback: (payload: unknown) => void) => onMock("run-output", callback),
    },
  },
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: invokeMock,
  on: onMock,
  openExternal: vi.fn(),
  desktop: desktopMock,
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: themeState.resolvedTheme, resolvedTheme: themeState.resolvedTheme, setTheme: vi.fn() }),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/sentry", () => ({
  captureSentryException: vi.fn(),
}))

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    loadAddon = vi.fn()
    open = vi.fn()
    dispose = vi.fn()
    write = vi.fn()
    clear = vi.fn()
    onData = vi.fn(() => ({ dispose: vi.fn() }))
    options: { theme?: unknown } = {}
    cols = 80
    rows = 24
    constructor() {
      terminalInstances.push(this as unknown as (typeof terminalInstances)[number])
    }
  },
}))

vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit = vi.fn()
  },
}))

import "@xterm/xterm/css/xterm.css"

const noop = () => {}

function renderPanel(props: Partial<Parameters<typeof TerminalPanel>[0] & { ref?: never }> = {}) {
  const defaults = {
    visible: true,
    onClose: noop,
    runState: null as RunState | null,
    onKillRun: noop,
    onInsertOutput: noop,
    onInsertFigures: noop,
    onDismissResult: noop,
  }
  return render(<TerminalPanel {...defaults} {...props} />)
}

function channelCallback(channel: string): ((payload: unknown) => void) | undefined {
  const call = onMock.mock.calls.find(([ch]) => ch === channel)
  return call?.[1]
}

function runResultPayload(overrides: Record<string, unknown> = {}) {
  return {
    run_id: "run-1",
    language: "python",
    exitCode: 0,
    timedOut: false,
    stdout: "hello\n",
    stderr: "",
    durationMs: 120,
    artifacts: [],
    ...overrides,
  }
}

describe("parseRunResult", () => {
  it("accepts a valid result payload", () => {
    const result = parseRunResult(runResultPayload({ artifacts: [{ name: "f.png", dataUrl: "data:image/png;base64,x" }] }))
    expect(result).toMatchObject({ run_id: "run-1", exitCode: 0, stdout: "hello\n" })
    expect(result?.artifacts).toEqual([{ name: "f.png", dataUrl: "data:image/png;base64,x" }])
  })

  it("rejects malformed payloads", () => {
    expect(parseRunResult(null)).toBeNull()
    expect(parseRunResult("x")).toBeNull()
    expect(parseRunResult({})).toBeNull()
    expect(parseRunResult({ run_id: 1 })).toBeNull()
    expect(parseRunResult(runResultPayload({ exitCode: "0" }))).toBeNull()
    expect(parseRunResult(runResultPayload({ artifacts: [{ name: 1, dataUrl: "x" }] }))).toBeNull()
    expect(parseRunResult(runResultPayload({ artifacts: "nope" }))).toBeNull()
  })
})

describe("TerminalPanel", () => {
  it("replays a completed run when the terminal first mounts", async () => {
    const result = parseRunResult(runResultPayload({ stdout: 'completed before loading\n' }))!
    renderPanel({ runState: { draftId: 'draft-1', blockId: 'b1', runId: 'run-1', command: 'python3 blk.py', status: 'done', result } })
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('start_terminal'))
    expect(terminalInstances[0].write).toHaveBeenCalledWith('completed before loading\n')
    expect(terminalInstances[0].write).toHaveBeenCalledWith('\r\n\x1b[90m→ exit 0 in 0.1s\x1b[0m\r\n')
  })

  it("preserves the terminal buffer and process when switching themes", async () => {
    themeState.resolvedTheme = 'light'
    const view = renderPanel()
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('start_terminal'))
    const term = terminalInstances[0]
    themeState.resolvedTheme = 'dark'
    view.rerender(<TerminalPanel visible runState={null} onKillRun={noop} onInsertOutput={noop} onInsertFigures={noop} onDismissResult={noop} />)
    expect(terminalInstances).toHaveLength(1)
    expect(term.dispose).not.toHaveBeenCalled()
    expect(term.options.theme).toMatchObject({ background: '#0d0d0d' })
    themeState.resolvedTheme = 'light'
  })
  beforeEach(() => {
    vi.clearAllMocks()
    terminalInstances.length = 0
    themeState.resolvedTheme = 'light'
  })

  it("starts the backend terminal and syncs the initial size on mount", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    expect(invokeMock).toHaveBeenCalledWith("resize_terminal", { cols: 80, rows: 24 })
  })

  it("renders the terminal chrome when visible", async () => {
    const { getByText } = renderPanel()
    expect(getByText("Terminal")).toBeInTheDocument()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
  })

  it("writes the MOTD after a successful start", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    await waitFor(() => {
      expect(term.write).toHaveBeenCalledWith(expect.stringContaining("Underleaf terminal"))
    })
  })

  it("writes decoded pty output bytes to the terminal", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const payload = Buffer.from("hello\n", "utf8").toString("base64")
    await act(async () => {
      channelCallback("pty-output")?.(payload)
    })
    expect(term.write).toHaveBeenCalledWith(new Uint8Array(Buffer.from("hello\n")))
  })

  it("marks the terminal disconnected and prints a notice on pty-close", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    await act(async () => {
      channelCallback("pty-close")?.("")
    })
    expect(term.write).toHaveBeenCalledWith("\r\n\x1b[31m[Process exited]\x1b[0m\r\n")
    expect(screen.getByText("Restart")).toBeInTheDocument()
  })

  it("shows the stopped state when disconnected", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    await act(async () => {
      channelCallback("pty-close")?.("")
    })
    expect(screen.getByText("Terminal stopped")).toBeInTheDocument()
  })

  it("forwards user input to write_terminal once connected", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const dataHandler = term.onData.mock.calls[0][0]
    await act(async () => {
      dataHandler("ls\n")
    })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("write_terminal", { data: "ls\n" })
    })
  })

  it("stops the backend terminal on unmount", async () => {
    const { unmount } = renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    unmount()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("stop_terminal")
    })
  })

  it("tolerates start_terminal failures", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "start_terminal" ? Promise.reject(new Error("boom")) : Promise.resolve(undefined),
    )
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    expect(screen.getByText("Restart")).toBeInTheDocument()
  })

  it("tolerates invalid base64 pty-output payloads", async () => {
    invokeMock.mockImplementation(async () => undefined)
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const callsBefore = term.write.mock.calls.length
    await act(async () => {
      channelCallback("pty-output")?.("!!!not-base64!!!")
    })
    expect(term.write).toHaveBeenCalledTimes(callsBefore)
  })

  it("tolerates non-string pty-output payloads", async () => {
    invokeMock.mockImplementation(async () => undefined)
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const callsBefore = term.write.mock.calls.length
    await act(async () => {
      channelCallback("pty-output")?.({ evil: true })
    })
    expect(term.write).toHaveBeenCalledTimes(callsBefore)
  })

  it("stops forwarding user input after pty-close", async () => {
    invokeMock.mockImplementation(async () => undefined)
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const dataHandler = term.onData.mock.calls[0][0]
    await act(async () => {
      dataHandler("ls\n")
    })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("write_terminal", { data: "ls\n" })
    })
    await act(async () => {
      channelCallback("pty-close")?.("")
    })
    await act(async () => {
      dataHandler("id\n")
    })
    expect(invokeMock).not.toHaveBeenCalledWith("write_terminal", { data: "id\n" })
  })

  it("tolerates write_terminal failures", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "write_terminal" ? Promise.reject(new Error("not running")) : Promise.resolve(undefined),
    )
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const dataHandler = term.onData.mock.calls[0][0]
    await act(async () => {
      dataHandler("ls\n")
    })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("write_terminal", { data: "ls\n" })
    })
  })

  it("restarts the terminal from the restart button after pty-close", async () => {
    invokeMock.mockImplementation(async () => undefined)
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    invokeMock.mockClear()
    await act(async () => {
      channelCallback("pty-close")?.("")
    })
    const restart = screen.getByText("Restart")
    await act(async () => {
      restart.click()
    })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
  })

  it("writes an empty pty-output payload as an empty byte array", async () => {
    invokeMock.mockImplementation(async () => undefined)
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    await act(async () => {
      channelCallback("pty-output")?.("")
    })
    expect(term.write).toHaveBeenCalledWith(new Uint8Array(0))
  })

  it("shows a running chip with the command and a Kill button", async () => {
    const onKillRun = vi.fn()
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "running" }
    renderPanel({ runState, onKillRun })
    expect(screen.getByText("python3 blk.py")).toBeInTheDocument()
    const kill = screen.getByText("Kill")
    await act(async () => {
      kill.click()
    })
    expect(onKillRun).toHaveBeenCalled()
  })

  it("streams run-output into the buffer with a command header", async () => {
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "running" }
    renderPanel({ runState })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const payload = Buffer.from("out\n", "utf8").toString("base64")
    await act(async () => {
      channelCallback("run-output")?.({ run_id: "run-1", data: payload })
    })
    expect(term.write).toHaveBeenCalledWith("\r\n\x1b[36m❯ python3 blk.py\x1b[0m\r\n")
    expect(term.write).toHaveBeenCalledWith(new Uint8Array(Buffer.from("out\n")))
  })

  it("ignores run-output for unknown run ids", async () => {
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "running" }
    renderPanel({ runState })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    term.write.mockClear()
    await act(async () => {
      channelCallback("run-output")?.({ run_id: "other", data: Buffer.from("x").toString("base64") })
    })
    expect(term.write).not.toHaveBeenCalled()
  })

  it("prints the exit line when a run completes", async () => {
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "running" }
    const { rerender } = renderPanel({ runState })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const payload = Buffer.from("out\n", "utf8").toString("base64")
    await act(async () => {
      channelCallback("run-output")?.({ run_id: "run-1", data: payload })
    })
    rerender(<TerminalPanel visible onClose={noop} runState={{ ...runState, status: "done", result: runResultPayload({ stdout: "out\n" }) }} onKillRun={noop} onInsertOutput={noop} onInsertFigures={noop} onDismissResult={noop} />)
    expect(term.write).toHaveBeenCalledWith("\r\n\x1b[90m→ exit 0 in 0.1s\x1b[0m\r\n")
  })

  it("prints full output + exit line when the panel missed the stream", async () => {
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "running" }
    const { rerender } = renderPanel({ runState })
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    term.write.mockClear()
    rerender(<TerminalPanel visible onClose={noop} runState={{ ...runState, status: "done", result: runResultPayload({ stdout: "full\n", exitCode: 1 }) }} onKillRun={noop} onInsertOutput={noop} onInsertFigures={noop} onDismissResult={noop} />)
    expect(term.write).toHaveBeenCalledWith("full\n")
    expect(term.write).toHaveBeenCalledWith("\r\n\x1b[90m→ exit 1 in 0.1s\x1b[0m\r\n")
  })

  it("shows the done chip with insert actions for artifacts", async () => {
    const onInsertOutput = vi.fn()
    const onInsertFigures = vi.fn()
    const result = runResultPayload({ artifacts: [{ name: "f.png", dataUrl: "data:image/png;base64,x" }] })
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "done", result }
    renderPanel({ runState, onInsertOutput, onInsertFigures })
    expect(screen.getByText(/exit 0/)).toBeInTheDocument()
    const insertOutput = screen.getByText("Insert output")
    const insertFigures = screen.getByText("Insert figures")
    await act(async () => {
      insertOutput.click()
      insertFigures.click()
    })
    expect(onInsertOutput).toHaveBeenCalledWith(result)
    expect(onInsertFigures).toHaveBeenCalledWith(result)
  })

  it("does not offer figure insertion without artifacts", async () => {
    const runState: RunState = { draftId: "draft-1", blockId: "b1", runId: "run-1", command: "python3 blk.py", status: "done", result: runResultPayload() }
    renderPanel({ runState })
    expect(screen.queryByText("Insert figures")).toBeNull()
  })

  it("clears the terminal buffer from the clear button", async () => {
    renderPanel()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    const term = terminalInstances[0]
    const clearButton = screen.getByTitle("Clear")
    await act(async () => {
      clearButton.click()
    })
    expect(term.clear).toHaveBeenCalled()
  })
})
