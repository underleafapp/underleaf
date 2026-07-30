import { useRef, useEffect, forwardRef, useImperativeHandle, useState, useCallback } from "react"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import "@xterm/xterm/css/xterm.css"
import { Button } from "@/components/ui/button"
import { XIcon } from "@phosphor-icons/react"
import { isTauri } from "@/lib/is-tauri"
import { cn } from "@/lib/utils"
import { useTheme } from "@/lib/theme-provider"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"

// biome-ignore lint/suspicious/noEmptyInterface: empty handle is intentional
export interface TerminalPanelHandle {}

interface TerminalPanelProps {
  visible: boolean
  onClose?: () => void
}

export const TerminalPanel = forwardRef<TerminalPanelHandle, TerminalPanelProps>(
  function TerminalPanel({ visible, onClose }, ref) {
    const { resolvedTheme } = useTheme()
    const isDark = resolvedTheme === "dark"
    const containerRef = useRef<HTMLDivElement>(null)
    const terminalRef = useRef<Terminal | null>(null)
    const fitAddonRef = useRef<FitAddon | null>(null)
    const unlistenRef = useRef<Array<() => void>>([])
    const isRunning = useRef(false)
    const [connected, setConnected] = useState(false)

    const startTerminal = useCallback(async () => {
      if (!isTauri()) return
      try {
        const { invoke } = await import("@tauri-apps/api/core")
        await invoke("start_terminal")
        isRunning.current = true
        setConnected(true)
      } catch (err) {
        logger.error("Failed to start terminal", { error: err instanceof Error ? err.message : String(err) })
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalStart" })
        setConnected(false)
      }
    }, [])

    const stopTerminal = useCallback(async () => {
      if (!isTauri()) return
      try {
        const { invoke } = await import("@tauri-apps/api/core")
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

    // Create xterm.js terminal
    useEffect(() => {
      if (!visible || !containerRef.current || !isTauri()) return

      const term = new Terminal({
        fontSize: 13,
        fontFamily: "'Geist Mono Variable', 'SF Mono', Monaco, 'Cascadia Code', Consolas, monospace",
        cursorBlink: true,
        cursorStyle: "block",
        allowTransparency: true,
        theme: isDark ? darkTheme : lightTheme,
      })

      const fitAddon = new FitAddon()
      term.loadAddon(fitAddon)
      term.open(containerRef.current)
      fitAddon.fit()

      // Sync initial PTY size to kernel
      ;(async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core")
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
          if (isTauri()) {
            ;(async () => {
              try {
                const { invoke } = await import("@tauri-apps/api/core")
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

      ;(async () => {
        const { listen } = await import("@tauri-apps/api/event")
        unlistenOutput = await listen<string>("pty-output", (event) => {
          try {
            const binaryStr = atob(event.payload)
            const bytes = new Uint8Array(binaryStr.length)
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i)
            }
            term.write(bytes)
          } catch (err) {
            logger.warn(`[terminal] term.write failed: ${err instanceof Error ? err.message : String(err)}`)
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "terminalWrite" })
          }
        })
        unlistenClose = await listen("pty-close", () => {
          isRunning.current = false
          setConnected(false)
          term.write("\r\n\x1b[31m[Process exited]\x1b[0m\r\n")
        })
        unlistenRef.current = [unlistenOutput, unlistenClose]
      })()

      // Send user input to backend
      const disposeData = term.onData((data) => {
        if (!isTauri() || !isRunning.current) return
        ;(async () => {
          try {
            const { invoke } = await import("@tauri-apps/api/core")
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
            if (term && isTauri()) {
              ;(async () => {
                try {
                  const { invoke } = await import("@tauri-apps/api/core")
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

    if (!isTauri()) return null

    return (
      <div
        className={cn(
          "flex flex-col border-t border-border transition-all duration-200 overflow-hidden",
          isDark ? "bg-[#0d0d0d]" : "bg-white",
          visible ? "h-64 min-h-[120px]" : "h-0 min-h-0"
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "flex items-center gap-2 px-3 h-8 shrink-0 border-b",
            isDark ? "bg-[#1a1a1a] border-[#333]" : "bg-muted/30 border-border"
          )}
        >
          <span className="font-mono text-xs font-bold text-muted-foreground">{">_"}</span>
          <span className="text-xs font-medium text-muted-foreground">Terminal</span>
          <div className="flex-1" />
          {!connected && isRunning.current === false && (
            <button type="button"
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

        {/* Terminal container */}
        <div ref={containerRef} className="flex-1 min-h-0" />
      </div>
    )
  }
)
