import { useRef, useEffect, useCallback, forwardRef, useImperativeHandle, useState } from "react"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import "@xterm/xterm/css/xterm.css"
import { Button } from "@/components/ui/button"
import { Terminal as TerminalIcon, X } from "lucide-react"
import { isTauri } from "@/lib/is-tauri"
import { cn } from "@/lib/utils"

export interface TerminalPanelHandle {
  sendCode: (code: string, language?: string) => void
}

interface TerminalPanelProps {
  visible: boolean
  onClose?: () => void
}

let termInstance: Terminal | null = null
let fitAddonInstance: FitAddon | null = null

export const TerminalPanel = forwardRef<TerminalPanelHandle, TerminalPanelProps>(
  function TerminalPanel({ visible, onClose }, ref) {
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
        console.error("Failed to start terminal:", err)
        setConnected(false)
      }
    }, [])

    const stopTerminal = useCallback(async () => {
      if (!isTauri()) return
      try {
        const { invoke } = await import("@tauri-apps/api/core")
        await invoke("stop_terminal")
      } catch {
        // ignore
      }
      isRunning.current = false
      setConnected(false)
    }, [])

    // Create xterm.js terminal
    useEffect(() => {
      if (!visible || !containerRef.current || !isTauri()) return

      const term = new Terminal({
        fontSize: 13,
        fontFamily: "'Geist Mono Variable', 'SF Mono', Monaco, 'Cascadia Code', Consolas, monospace",
        cursorBlink: true,
        cursorStyle: "block",
        allowTransparency: true,
        theme: {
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
        },
      })

      const fitAddon = new FitAddon()
      term.loadAddon(fitAddon)
      term.open(containerRef.current)
      fitAddon.fit()

      terminalRef.current = term
      fitAddonRef.current = fitAddon
      termInstance = term
      fitAddonInstance = fitAddon

      // Resize observer
      const ro = new ResizeObserver(() => {
        try { fitAddon.fit() } catch {}
      })
      ro.observe(containerRef.current)

      // Start backend terminal
      startTerminal()

      // Listen for PTY output
      let unlistenOutput: (() => void) | null = null
      let unlistenClose: (() => void) | null = null

      ;(async () => {
        const { listen } = await import("@tauri-apps/api/event")
        unlistenOutput = await listen<string>("pty-output", (event) => {
          try {
            const decoded = atob(event.payload)
            term.write(decoded)
          } catch {}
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
          } catch {}
        })()
      })

      return () => {
        ro.disconnect()
        disposeData.dispose()
        unlistenRef.current.forEach((fn) => fn())
        unlistenRef.current = []
        stopTerminal()
        term.dispose()
        terminalRef.current = null
        fitAddonRef.current = null
        if (termInstance === term) termInstance = null
        if (fitAddonInstance === fitAddon) fitAddonInstance = null
      }
    }, [visible, startTerminal, stopTerminal])

    // Refit on visibility change
    useEffect(() => {
      if (visible && fitAddonRef.current) {
        setTimeout(() => {
          try { fitAddonRef.current?.fit() } catch {}
        }, 50)
      }
    }, [visible])

    // Expose sendCode to parent
    useImperativeHandle(ref, () => ({
      sendCode(code: string) {
        const term = terminalRef.current
        if (!term) return
        term.write(code.replace(/\n/g, "\r\n"))
        // Auto-execute by sending Enter
        setTimeout(() => {
          term.write("\r")
          if (isTauri() && isRunning.current) {
            ;(async () => {
              try {
                const { invoke } = await import("@tauri-apps/api/core")
                await invoke("write_terminal", { data: code + "\n" })
              } catch {}
            })()
          }
        }, 50)
      },
    }), [])

    if (!isTauri()) return null

    return (
      <div
        className={cn(
          "flex flex-col border-t border-border bg-[#0d0d0d] transition-all duration-200 overflow-hidden",
          visible ? "h-64 min-h-[120px]" : "h-0 min-h-0"
        )}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-3 h-8 shrink-0 bg-[#1a1a1a] border-b border-[#333]">
          <TerminalIcon className="size-3.5 text-green-400" />
          <span className="text-xs font-medium text-muted-foreground">Terminal</span>
          <div className="flex-1" />
          {!connected && isRunning.current === false && (
            <button
              onClick={startTerminal}
              className="text-[10px] px-2 py-0.5 rounded bg-green-700/50 text-green-300 hover:bg-green-700 transition-colors"
            >
              Restart
            </button>
          )}
          {connected && (
            <span className="text-[10px] text-green-500 flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-green-500 inline-block" />
              Connected
            </span>
          )}
          {onClose && (
            <Button variant="ghost" size="icon-xs" onClick={onClose} className="text-muted-foreground hover:text-white">
              <X className="size-3.5" />
            </Button>
          )}
        </div>

        {/* Terminal container */}
        <div ref={containerRef} className="flex-1 min-h-0" />
      </div>
    )
  }
)
