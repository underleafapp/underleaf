export interface WindowNavigationEvent {
  preventDefault(): void
}

export interface WindowContextMenuParams {
  misspelledWord?: string
  dictionarySuggestions?: string[]
  editFlags: {
    canCut: boolean
    canCopy: boolean
    canPaste: boolean
    canSelectAll: boolean
  }
}

interface WindowWebContentsEventMap {
  "did-start-loading": []
  "did-finish-load": []
  "will-navigate": [event: WindowNavigationEvent, url: string]
  "will-redirect": [event: WindowNavigationEvent, url: string]
  "context-menu": [event: WindowNavigationEvent, params: WindowContextMenuParams]
}

export interface WindowWebContents {
  on<E extends keyof WindowWebContentsEventMap>(event: E, listener: (...args: WindowWebContentsEventMap[E]) => void): void
  once<E extends keyof WindowWebContentsEventMap>(event: E, listener: (...args: WindowWebContentsEventMap[E]) => void): void
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" }): void
  replaceMisspelling(word: string): void
  session: { addWordToSpellCheckerDictionary(word: string): void }
  cut(): void
  copy(): void
  paste(): void
  selectAll(): void
}

interface DesktopWindowEventMap {
  "ready-to-show": []
  closed: []
}

export interface DesktopWindow {
  webContents: WindowWebContents
  show(): void
  loadFile(filePath: string): Promise<unknown> | void
  loadURL(url: string): Promise<unknown> | void
  on<E extends keyof DesktopWindowEventMap>(event: E, listener: (...args: DesktopWindowEventMap[E]) => void): void
  once<E extends keyof DesktopWindowEventMap>(event: E, listener: (...args: DesktopWindowEventMap[E]) => void): void
}

export interface BrowserWindowFactoryDeps {
  create(options: Record<string, unknown>): DesktopWindow
  packaged: boolean
  packagedRendererPath: string
  rendererUrl: string
  trustedRendererUrl: string
  preloadPath: string
  isMac: boolean
  isTrustedNavigation(url: string): boolean
  externalHttpUrl(url: string): string | null
  openExternal(url: string): void
  onReadyToShow(window: DesktopWindow): void
  onRendererReady(window: DesktopWindow): void
  onStartLoading(window: DesktopWindow): void
  onClosed(window: DesktopWindow): void
  onCreated?(window: DesktopWindow): void
}

/**
 * Creates a locked-down renderer window and owns navigation policy. Native
 * lifecycle callbacks remain injected so this module is unit-testable without
 * importing Electron or creating a process-wide window.
 */
export function createBrowserWindowFactory(deps: BrowserWindowFactoryDeps): () => DesktopWindow {
  return () => {
    const window = deps.create({
      width: 1280,
      height: 800,
      minWidth: 900,
      minHeight: 600,
      title: "Underleaf",
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 16, y: 14 },
      ...(deps.isMac
        ? { vibrancy: "sidebar", visualEffectState: "followWindow" }
        : {}),
      show: false,
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
      },
    })

    window.webContents.on("did-start-loading", () => deps.onStartLoading(window))
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (!deps.isTrustedNavigation(url)) {
        const external = deps.externalHttpUrl(url)
        if (external) deps.openExternal(external)
      }
      return { action: "deny" }
    })
    const blockUntrustedNavigation = (event: { preventDefault(): void }, url: string) => {
      if (deps.isTrustedNavigation(url)) return
      event.preventDefault()
      const external = deps.externalHttpUrl(url)
      if (external) deps.openExternal(external)
    }
    window.webContents.on("will-navigate", blockUntrustedNavigation)
    window.webContents.on("will-redirect", blockUntrustedNavigation)
    window.once("ready-to-show", () => {
      window.show()
      deps.onReadyToShow(window)
    })
    window.webContents.once("did-finish-load", () => deps.onRendererReady(window))
    window.on("closed", () => deps.onClosed(window))
    deps.onCreated?.(window)

    if (deps.packaged) void window.loadFile(deps.packagedRendererPath)
    else void window.loadURL(deps.rendererUrl)
    return window
  }
}
