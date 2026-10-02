import type {
  DesktopCommand,
  DesktopCommandArgs,
  DesktopCommandResult,
  DesktopEventChannel,
  DesktopEventPayload,
} from "./desktop-contract"

export type DesktopUnsubscribe = () => void

/**
 * The smallest transport needed to build the desktop capability surface.
 * Electron owns the transport; feature code only receives the capabilities
 * below. Keeping this interface here makes both the preload and renderer
 * adapters consume the same compile-time contract.
 */
export interface DesktopTransport {
  invoke<C extends DesktopCommand>(
    command: C,
    args?: DesktopCommandArgs<C>,
  ): Promise<DesktopCommandResult<C>>
  on<C extends DesktopEventChannel>(
    channel: C,
    callback: (payload: DesktopEventPayload<C>) => void,
  ): DesktopUnsubscribe
  openExternal(url: string): Promise<void>
  authListenerReady(): Promise<void>
}

export interface DesktopCapabilities {
  files: {
    openDialog(): Promise<string | null>
    saveDialog(defaultName?: string): Promise<string | null>
    read(path: string): Promise<string>
    write(path: string, data: string, options?: { expectedContent?: string; exclusive?: boolean }): Promise<void>
    documentsDirectory(): Promise<string>
    list(path: string): Promise<string[]>
    createDirectory(path: string): Promise<void>
    move(source: string, destination: string): Promise<void>
    delete(path: string): Promise<void>
  }
  terminal: {
    start(): Promise<void>
    write(data: string): Promise<void>
    resize(cols: number, rows: number): Promise<void>
    stop(): Promise<void>
  }
  code: {
    run(input: {
      draftId: string
      blockId: string
      code: string
      language: string
      args: string
    }): Promise<{ run_id: string; file_path: string; command: string }>
    kill(): Promise<void>
    cleanup(draftId: string, blockId: string): Promise<void>
  }
  updates: {
    check(): Promise<{ available: boolean; version: string | null }>
    install(): Promise<void>
  }
  appearance: {
    setTheme(theme: "light" | "dark" | "system"): Promise<void>
    accentColor(): Promise<string>
  }
  editor: {
    setMenuState(state: Record<string, boolean>): Promise<void>
    setExportProgress(active: boolean): Promise<void>
    setAgentBadge(count: number): Promise<void>
  }
  notifications: {
    show(title: string, body: string): Promise<void>
  }
  events: {
    onPtyOutput(callback: (payload: string) => void): DesktopUnsubscribe
    onPtyClose(callback: () => void): DesktopUnsubscribe
    onRunOutput(callback: (payload: { run_id: string; data: string }) => void): DesktopUnsubscribe
    onRunResult(callback: (payload: {
      run_id: string
      language: string
      exitCode: number | null
      timedOut: boolean
      stdout: string
      stderr: string
      durationMs: number
      artifacts: Array<{ name: string; dataUrl: string }>
    }) => void): DesktopUnsubscribe
    onMenuAction(callback: (action: string) => void): DesktopUnsubscribe
    onOpenFileRequest(callback: (path: string) => void): DesktopUnsubscribe
    onAuthComplete(callback: (payload: { code: string; state: string }) => void): DesktopUnsubscribe
  }
  openExternal(url: string): Promise<void>
  authListenerReady(): Promise<void>
}

export function createDesktopCapabilities(transport: DesktopTransport): DesktopCapabilities {
  return {
    files: {
      openDialog: () => transport.invoke("open_file_dialog"),
      saveDialog: (defaultName) => transport.invoke("save_file_dialog", defaultName ? { defaultName } : undefined),
      read: (path) => transport.invoke("read_underleaf_file", { path }),
      write: (path, data, options) => transport.invoke("write_underleaf_file", { path, data, ...options }),
      documentsDirectory: () => transport.invoke("get_documents_dir"),
      list: (path) => transport.invoke("list_directory", { path }),
      createDirectory: (path) => transport.invoke("create_directory", { path }),
      move: (source, destination) => transport.invoke("move_file", { source, destination }),
      delete: (path) => transport.invoke("delete_file", { path }),
    },
    terminal: {
      start: () => transport.invoke("start_terminal"),
      write: (data) => transport.invoke("write_terminal", { data }),
      resize: (cols, rows) => transport.invoke("resize_terminal", { cols, rows }),
      stop: () => transport.invoke("stop_terminal"),
    },
    code: {
      run: (input) => transport.invoke("run_code_block", input),
      kill: () => transport.invoke("kill_code_run"),
      cleanup: (draftId, blockId) => transport.invoke("cleanup_code_block", { draftId, blockId }),
    },
    updates: {
      check: () => transport.invoke("check_for_updates"),
      install: () => transport.invoke("install_update"),
    },
    appearance: {
      setTheme: (theme) => transport.invoke("set_native_theme", { theme }),
      accentColor: () => transport.invoke("get_accent_color"),
    },
    editor: {
      setMenuState: (state) => transport.invoke("set_menu_state", { state }),
      setExportProgress: (active) => transport.invoke("set_export_progress", { active }),
      setAgentBadge: (count) => transport.invoke("set_agent_badge", { count }),
    },
    notifications: {
      show: (title, body) => transport.invoke("notify", { title, body }),
    },
    events: {
      onPtyOutput: (callback) => transport.on("pty-output", callback),
      onPtyClose: (callback) => transport.on("pty-close", callback),
      onRunOutput: (callback) => transport.on("run-output", callback),
      onRunResult: (callback) => transport.on("run-result", callback),
      onMenuAction: (callback) => transport.on("menu-action", callback),
      onOpenFileRequest: (callback) => transport.on("open-file-request", callback),
      onAuthComplete: (callback) => transport.on("auth-complete", callback),
    },
    openExternal: transport.openExternal,
    authListenerReady: transport.authListenerReady,
  }
}
