/**
 * Application-level Electron lifecycle orchestration.
 *
 * This module deliberately knows nothing about Electron's concrete `app`
 * object.  The process entrypoint supplies a narrow port, which keeps the
 * ordering-sensitive startup and single-instance behavior testable without
 * importing Electron or constructing a BrowserWindow.
 */

export interface AppLifecyclePort {
  requestSingleInstanceLock(): boolean
  quit(): void
  whenReady(): PromiseLike<unknown>
  setAsDefaultProtocolClient(protocol: string): boolean
  onSecondInstance(listener: (argv: string[]) => void): void
  onOpenFile(listener: (event: PreventableEvent, filePath: string) => void): void
  onOpenUrl(listener: (event: PreventableEvent, url: string) => void): void
  onWindowAllClosed(listener: () => void): void
  onActivate(listener: () => void): void
  onWillQuit(listener: () => void): void
}

export interface MainLifecycleDeps {
  app: AppLifecyclePort
  isMac: boolean
  isPackaged: boolean
  protocol: string
  argv: () => string[]
  findArgvTarget: (argv: string[]) => string | null
  handleArgvTarget: (target: string) => void
  openFile: (filePath: string) => void
  openUrl: (url: string) => void
  showAndFocus: () => void
  initializeReady: () => void | Promise<void>
  createWindow: () => void
  drainPendingOpenFiles: () => void
  dispose: () => void
  warn: (message: string) => void
}

export interface MainLifecycleController {
  hasSingleInstanceLock: boolean
}

export interface PreventableEvent {
  preventDefault(): void
}

function handleTarget(deps: MainLifecycleDeps, target: string | null): void {
  if (target) deps.handleArgvTarget(target)
}

function registerEventHandlers(deps: MainLifecycleDeps): void {
  deps.app.onSecondInstance((argv) => {
    deps.showAndFocus()
    handleTarget(deps, deps.findArgvTarget(argv))
  })

  deps.app.onOpenFile((event, filePath) => {
    event.preventDefault()
    deps.openFile(filePath)
  })

  deps.app.onOpenUrl((event, url) => {
    event.preventDefault()
    deps.openUrl(url)
  })

  deps.app.onWindowAllClosed(() => {
    // macOS keeps the app alive in the Dock/tray; other platforms quit.
    if (!deps.isMac) deps.app.quit()
  })

  deps.app.onActivate(() => deps.showAndFocus())
  deps.app.onWillQuit(() => deps.dispose())
}

/**
 * Starts the native application lifecycle and returns the lock result.
 * `initializeReady` runs before the first window is created so IPC handlers
 * and capability context are always available to renderer startup events.
 */
export function startMainLifecycle(deps: MainLifecycleDeps): MainLifecycleController {
  const hasSingleInstanceLock = deps.isMac || deps.app.requestSingleInstanceLock()
  if (!hasSingleInstanceLock) {
    deps.app.quit()
    return { hasSingleInstanceLock }
  }

  registerEventHandlers(deps)

  void deps.app.whenReady().then(async () => {
    await deps.initializeReady()
    if (deps.isPackaged && !deps.app.setAsDefaultProtocolClient(deps.protocol)) {
      deps.warn(`[main] failed to register ${deps.protocol}:// protocol`)
    }
    deps.createWindow()

    if (!deps.isMac) {
      handleTarget(deps, deps.findArgvTarget(deps.argv()))
    }
    deps.drainPendingOpenFiles()
  })

  return { hasSingleInstanceLock }
}
