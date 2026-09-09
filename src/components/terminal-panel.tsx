import { useRef, useEffect, forwardRef, useImperativeHandle, useState, useCallback } from "react"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import "@xterm/xterm/css/xterm.css"
import { Button } from "@/components/ui/button"
import { XIcon, StopIcon, TrashIcon, SpinnerGapIcon, CheckCircleIcon, WarningCircleIcon, TextAlignLeftIcon, ImageSquareIcon } from "@phosphor-icons/react"
import { isDesktop } from "@/lib/desktop-env"
import { invoke, on } from "@/lib/desktop-bridge"
import { decodePtyOutput } from "@/lib/pty-codec"
import { cn } from "@/lib/utils"
import { useTheme } from "@/lib/theme-provider"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"

// biome-ignore lint/suspicious/noEmptyInterface: empty handle is intentional
export interface TerminalPanelHandle {}

export interface RunResultArtifact {
  name: string
  dataUrl: string
}

export interface RunResultPayload {
  run_id: string
  language?: string
  exitCode: number | null
  timedOut: boolean
  stdout: string
  stderr: string
  durationMs: number
  artifacts: RunResultArtifact[]
}

export interface RunState {
  draftId: string
  blockId: string
  runId: string
  command: string
  status: "running" | "done"
  result?: RunResultPayload
}

export function parseRunResult(payload: unknown): RunResultPayload | null {
  if (payload === null || typeof payload !== "object") return null
  const raw = payload as Record<string, unknown>
  if (typeof raw.run_id !== "string") return null
  if (raw.exitCode !== null && typeof raw.exitCode !== "number") return null
  if (typeof raw.timedOut !== "boolean") return null
  if (typeof raw.stdout !== "string" || typeof raw.stderr !== "string") return null
  if (typeof raw.durationMs !== "number") return null
  if (!Array.isArray(raw.artifacts)) return null
  const artifacts: RunResultArtifact[] = []
  for (const entry of raw.artifacts) {
    if (entry === null || typeof entry !== "object") return null
    const item = entry as Record<string, unknown>
    if (typeof item.name !== "string" || typeof item.dataUrl !== "string") return null
    artifacts.push({ name: item.name, dataUrl: item.dataUrl })
  }
  return {
    run_id: raw.run_id,
    language: typeof raw.language === "string" ? raw.language : undefined,
    exitCode: raw.exitCode,
    timedOut: raw.timedOut,
    stdout: raw.stdout,
    stderr: raw.stderr,
    durationMs: raw.durationMs,
    artifacts,
  }
}

function runOutputLines(result: RunResultPayload): number {
  const text = result.stdout + (result.stderr ? `\n${result.stderr}` : "")
  return text.trim() === "" ? 0 : text.split("\n").length
}

const MOTD = "\x1b[36mUnderleaf terminal — run a code block from any code editor to see its output here.\x1b[0m\r\n"

interface TerminalPanelProps {
  visible: boolean
  onClose?: () => void
  runState: RunState | null
  onKillRun: () => void
  onInsertOutput: (result: RunResultPayload) => void
  onInsertFigures: (result: RunResultPayload) => void
  onDismissResult: () => void
}

export const TerminalPanel = forwardRef<TerminalPanelHandle, TerminalPanelProps>(
  function TerminalPanel({ visible, onClose, runState, onKillRun, onInsertOutput, onInsertFigures, onDismissResult }, ref) {
    const { resolvedTheme } = useTheme()
    const isDark = resolvedTheme === "dark"
    const containerRef = useRef<HTMLDivElement>(null)
    const terminalRef = useRef<Terminal | null>(null)
    const fitAddonRef = useRef<FitAddon | null>(null)
    const unlistenRef = useRef<Array<() => void>>([])
    const isRunning = useRef(false)
    const activeRunRef = useRef<{ runId: string; command: string; received: boolean } | null>(null)
    const [connected, setConnected] = useState(false)

    const startTerminal = useCallback(async () => {
      if (!isDesktop()) return
      try {
        await invoke("start_terminal")
        isRunning.current = true
        setConnected(true)
        terminalRef.current?.write(MOTD)
      } catch (err) {
        logger.error("Failed to start terminal", { error: err instanceof Error ? err.message : String(err) })
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalStart" })
        setConnected(false)
      }
    }, [])

    const stopTerminal = useCallback(async () => {
      if (!isDesktop()) return
      try {
        await invoke("stop_terminal")
      } catch (err) {
        logger.warn(`[terminal] stop_terminal failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalStop" })
      }
      isRunning.current = false
      setConnected(false)
    }, [])

    const darkTheme = {
      background: "#0d0d0d",
      foreground: "#e0e0e0",
      cursor: "#e0e0e0",
      selectionBackground: "#264f78",
      black: "#1e1e1e",
      red: "#f44747",
      green: "#4ec9b0",
      yellow: "#dcdcaa",
      blue: "#569cd6",
      magenta: "#c586c0",
      cyan: "#9cdcfe",
      white: "#d4d4d4",
      brightBlack: "#808080",
      brightRed: "#f44747",
      brightGreen: "#4ec9b0",
      brightYellow: "#dcdcaa",
      brightBlue: "#569cd6",
      brightMagenta: "#c586c0",
      brightCyan: "#9cdcfe",
      brightWhite: "#ffffff",
    }

    const lightTheme = {
      background: "#ffffff",
      foreground: "#1e1e1e",
      cursor: "#1e1e1e",
      selectionBackground: "#add6ff",
      black: "#1e1e1e",
      red: "#cd3131",
      green: "#0dbc79",
      yellow: "#949800",
      blue: "#0451a5",
      magenta: "#bc05bc",
      cyan: "#0598bc",
      white: "#555555",
      brightBlack: "#666666",
      brightRed: "#cd3131",
      brightGreen: "#14ce14",
      brightYellow: "#e5e510",
      brightBlue: "#0451a5",
      brightMagenta: "#bc05bc",
      brightCyan: "#0598bc",
      brightWhite: "#a5a5a5",
    }

    // Track the active run from props so run-output events can be rendered.
    useEffect(() => {
      if (!runState) {
        activeRunRef.current = null
        return
      }
      if (runState.status === "running") {
        activeRunRef.current = { runId: runState.runId, command: runState.command, received: false }
      }
    }, [runState?.status, runState?.runId, runState?.command])

    // When a run completes, make sure its full output is visible in the buffer
    // (even when the panel mounted after the run already started) and print the
    // exit line.
    useEffect(() => {
      if (!runState || runState.status !== "done" || !runState.result) return
      const term = terminalRef.current
      if (!term) return
      const result = runState.result
      const active = activeRunRef.current
      const wasStreamed = active !== null && active.runId === runState.runId && active.received
      if (!wasStreamed) {
        const combined = result.stdout + (result.stderr ? result.stderr : "")
        if (combined !== "") term.write(combined)
      }
      const status = result.timedOut
        ? "timed out"
        : result.exitCode === null
          ? "terminated"
          : `exit ${result.exitCode}`
      term.write(`\r\n\x1b[90m→ ${status} in ${(result.durationMs / 1000).toFixed(1)}s\x1b[0m\r\n`)
      activeRunRef.current = null
    }, [runState])

    // Create xterm.js terminal
    useEffect(() => {
      if (!visible || !containerRef.current || !isDesktop()) return

      const term = new Terminal({
        fontSize: 13,
        fontFamily: "'Geist Mono Variable', 'SF Mono', Monaco, 'Cascadia Code', Consolas, monospace",
        cursorBlink: true,
        cursorStyle: "block",
        allowTransparency: true,
        scrollback: 5000,
        smoothScrollDuration: 80,
        theme: isDark ? darkTheme : lightTheme,
      })

      const fitAddon = new FitAddon()
      term.loadAddon(fitAddon)
      term.open(containerRef.current)
      fitAddon.fit()

      // Sync initial PTY size to kernel
      ;(async () => {
        try {
          await invoke("resize_terminal", { cols: term.cols, rows: term.rows })
        } catch (err) {
          logger.warn(`[terminal] resize_terminal failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalResize" })
        }
      })()

      terminalRef.current = term
      fitAddonRef.current = fitAddon

      // Resize observer — syncs xterm layout + kernel PTY size
      const sendResize = () => {
        try {
          fitAddon.fit()
          const dims = term
          if (isDesktop()) {
            ;(async () => {
              try {
                const cols = dims.cols
                const rows = dims.rows
                await invoke("resize_terminal", { cols, rows })
              } catch (err) {
                logger.warn(`[terminal] resize_terminal (observer) failed: ${err instanceof Error ? err.message : String(err)}`)
                captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalResizeObserver" })
              }
            })()
          }
        } catch (err) {
          logger.warn(`[terminal] fitAddon.fit failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalFitAddon" })
        }
      }
      let ro: ResizeObserver | null = null
      try {
        ro = new ResizeObserver(() => sendResize())
        ro.observe(containerRef.current)
      } catch (err) {
        logger.warn(`[terminal] ResizeObserver failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalResizeObserverInit" })
      }

      // Start backend terminal
      startTerminal()

      // Listen for PTY output
      let unlistenOutput: (() => void) | null = null
      let unlistenClose: (() => void) | null = null
      let unlistenRunOutput: (() => void) | null = null

      unlistenOutput = on("pty-output", (payload) => {
        try {
          term.write(decodePtyOutput(payload as string))
        } catch (err) {
          logger.warn(`[terminal] term.write failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalWrite" })
        }
      })
      unlistenClose = on("pty-close", () => {
        isRunning.current = false
        setConnected(false)
        term.write("\r\n\x1b[31m[Process exited]\x1b[0m\r\n")
      })
      unlistenRunOutput = on("run-output", (payload) => {
        if (payload === null || typeof payload !== "object") return
        const raw = payload as Record<string, unknown>
        if (typeof raw.run_id !== "string" || typeof raw.data !== "string") return
        const active = activeRunRef.current
        if (!active || active.runId !== raw.run_id) return
        if (!active.received) {
          active.received = true
          term.write(`\r\n\x1b[36m❯ ${active.command}\x1b[0m\r\n`)
        }
        try {
          term.write(decodePtyOutput(raw.data))
        } catch (err) {
          logger.warn(`[terminal] run-output write failed: ${err instanceof Error ? err.message : String(err)}`)
        }
      })
      unlistenRef.current = [unlistenOutput, unlistenClose, unlistenRunOutput]

      // Send user input to backend
      const disposeData = term.onData((data) => {
        if (!isDesktop() || !isRunning.current) return
        ;(async () => {
          try {
            await invoke("write_terminal", { data })
          } catch (err) {
            logger.warn(`[terminal] write_terminal failed: ${err instanceof Error ? err.message : String(err)}`)
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalWriteInput" })
          }
        })()
      })

      return () => {
        ro?.disconnect()
        disposeData.dispose()
        unlistenRef.current.forEach((fn) => fn())
        unlistenRef.current = []
        stopTerminal()
        term.dispose()
        terminalRef.current = null
        fitAddonRef.current = null
      }
    }, [visible, startTerminal, stopTerminal, isDark])

    // Sync xterm theme on theme switch
    useEffect(() => {
      const term = terminalRef.current
      if (term) {
        term.options.theme = isDark ? darkTheme : lightTheme
      }
    }, [isDark])

    // Refit on visibility change
    useEffect(() => {
      if (visible && fitAddonRef.current) {
        const id = setTimeout(() => {
          try {
            fitAddonRef.current?.fit()
            const term = terminalRef.current
            if (term && isDesktop()) {
              ;(async () => {
                try {
                  await invoke("resize_terminal", { cols: term.cols, rows: term.rows })
                } catch (err) {
                  logger.warn(`[terminal] resize_terminal (refit) failed: ${err instanceof Error ? err.message : String(err)}`)
                  captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalResizeRefit" })
                }
              })()
            }
          } catch (err) {
            logger.warn(`[terminal] fitAddonRef.fit failed: ${err instanceof Error ? err.message : String(err)}`)
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalFitRefit" })
          }
        }, 50)
        return () => clearTimeout(id)
      }
    }, [visible])

    // Expose nothing — all code execution goes through run_code_block
    useImperativeHandle(ref, () => ({}), [])

    if (!isDesktop()) return null

    const handleClear = () => {
      terminalRef.current?.clear()
    }

    return (
      <div
        className={cn(
          "flex flex-col border-t border-border transition-all duration-200 overflow-hidden",
          isDark ? "bg-[#0d0d0d]" : "bg-white",
          visible ? "h-72 min-h-[160px]" : "h-0 min-h-0"
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "flex items-center gap-2 px-3 h-8 shrink-0 border-b",
            isDark ? "bg-[#1a1a1a] border-[#333]" : "bg-muted/30 border-border"
          )}
        >
          <span className={cn("size-2 rounded-full", connected ? "bg-emerald-500" : "bg-muted-foreground/40")} />
          <span className="text-xs font-medium text-muted-foreground">Terminal</span>
          <div className="flex-1" />
          <button
            type="button"
            onClick={handleClear}
            title="Clear"
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <TrashIcon className="size-3.5" />
          </button>
          {connected && (
            <button
              type="button"
              onClick={() => void stopTerminal()}
              title="Stop terminal"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <StopIcon className="size-3.5" />
            </button>
          )}
          {!connected && (
            <button
              type="button"
              onClick={startTerminal}
              className="text-[10px] px-2 py-0.5 rounded bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            >
              Restart
            </button>
          )}
          {onClose && (
            <Button variant="ghost" size="icon-xs" onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <XIcon weight="regular" className="size-3.5" />
            </Button>
          )}
        </div>

        {/* Run result chip */}
        {runState && (
          <div
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 shrink-0 border-b text-xs",
              isDark ? "border-[#333] bg-[#141414]" : "border-border bg-muted/30"
            )}
          >
            {runState.status === "running" ? (
              <>
                <SpinnerGapIcon className="size-3.5 animate-spin text-muted-foreground" />
                <span className="font-mono text-[11px] text-muted-foreground truncate">{runState.command}</span>
                <div className="flex-1" />
                <Button size="xs" variant="secondary" onClick={onKillRun} className="gap-1 shrink-0">
                  <StopIcon className="size-3" />
                  Kill
                </Button>
              </>
            ) : runState.result ? (
              <>
                {runState.result.exitCode === 0 && !runState.result.timedOut ? (
                  <CheckCircleIcon className="size-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <WarningCircleIcon className="size-3.5 text-amber-500 shrink-0" />
                )}
                <span className="text-muted-foreground shrink-0">
                  {runState.result.timedOut
                    ? "timed out"
                    : runState.result.exitCode === null
                      ? "terminated"
                      : `exit ${runState.result.exitCode}`}
                  {" · "}
                  {(runState.result.durationMs / 1000).toFixed(1)}s
                  {" · "}
                  {runOutputLines(runState.result)} lines
                  {runState.result.artifacts.length > 0 && ` · ${runState.result.artifacts.length} figures`}
                </span>
                <div className="flex-1" />
                <Button size="xs" variant="secondary" onClick={() => onInsertOutput(runState.result!)} className="gap-1 shrink-0">
                  <TextAlignLeftIcon className="size-3" />
                  Insert output
                </Button>
                {runState.result.artifacts.length > 0 && (
                  <Button size="xs" variant="secondary" onClick={() => onInsertFigures(runState.result!)} className="gap-1 shrink-0">
                    <ImageSquareIcon className="size-3" />
                    Insert figures
                  </Button>
                )}
                <Button size="xs" variant="ghost" onClick={onDismissResult} title="Dismiss" className="shrink-0 px-1.5">
                  <XIcon className="size-3.5" />
                </Button>
              </>
            ) : null}
          </div>
        )}

        {/* Terminal container */}
        <div
          className={cn(
            "relative flex-1 min-h-0 [&_.xterm]:px-3 [&_.xterm]:py-2",
            isDark ? "bg-[#0d0d0d]" : "bg-white"
          )}
        >
          <div ref={containerRef} className="absolute inset-0" />
          {!connected && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <p className="text-xs text-muted-foreground">Terminal stopped</p>
            </div>
          )}
        </div>
      </div>
    )
  }
)
