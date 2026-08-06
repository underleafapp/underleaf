import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, act } from "@testing-library/react"
import { TerminalPanel } from "./terminal-panel"

const { invokeMock, onMock, terminalInstances } = vi.hoisted(() => ({
  invokeMock: vi.fn().mockResolvedValue(undefined),
  onMock: vi.fn<(channel: string, callback: (payload: unknown) => void) => (() => void)>(() => () => {}),
  terminalInstances: [] as Array<{
    loadAddon: ReturnType<typeof vi.fn>
    open: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    write: ReturnType<typeof vi.fn>
    onData: ReturnType<typeof vi.fn>
    options: { theme?: unknown }
    cols: number
    rows: number
  }>,
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: invokeMock,
  on: onMock,
  openExternal: vi.fn(),
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: "light", resolvedTheme: "light", setTheme: vi.fn() }),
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

function channelCallback(channel: string): ((payload: unknown) => void) | undefined {
  const call = onMock.mock.calls.find(([ch]) => ch === channel)
  return call?.[1]
}

describe("TerminalPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    terminalInstances.length = 0
  })

  it("starts the backend terminal and syncs the initial size on mount", async () => {
    render(<TerminalPanel visible onClose={() => {}} />)
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    expect(invokeMock).toHaveBeenCalledWith("resize_terminal", { cols: 80, rows: 24 })
  })

  it("renders the terminal chrome when visible", async () => {
    const { getByText } = render(<TerminalPanel visible />)
    expect(getByText("Terminal")).toBeInTheDocument()
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
  })

  it("writes decoded pty output bytes to the terminal", async () => {
    render(<TerminalPanel visible />)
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
    render(<TerminalPanel visible />)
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

  it("forwards user input to write_terminal once connected", async () => {
    render(<TerminalPanel visible />)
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
    const { unmount } = render(<TerminalPanel visible />)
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
    render(<TerminalPanel visible />)
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_terminal")
    })
    expect(screen.getByText("Restart")).toBeInTheDocument()
  })
})
