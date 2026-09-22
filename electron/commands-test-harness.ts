import { vi, type Mock } from "vitest"
import path from "node:path"
import {
  DEFAULT_ACCENT,
  PathAuthorizer,
  type CommandContext,
} from "./commands.ts"

export function makeCtx(
  overrides: Partial<Pick<CommandContext, "authorizer" | "runsDir">> = {},
): CommandContext & {
  fs: {
    readFileText: Mock
    writeFileText: Mock
    replaceFile: Mock
    writeFileTextExclusive: Mock
    listFileNames: Mock
    unlink: Mock
    rm: Mock
    mkdirSync: Mock
    stat: Mock
  }
  dialogs: { hasWindow: Mock; showOpenDialog: Mock; showSaveDialog: Mock }
  system: { getPath: Mock; shell: string; openExternal: Mock; getAccentColor: Mock }
  pty: { isRunning: Mock; start: Mock; stop: Mock; write: Mock; resize: Mock }
  runs: { start: Mock; kill: Mock; isRunning: Mock }
  send: Mock
  updater: { checkForUpdates: Mock; downloadAndInstall: Mock }
  theme: { setThemeSource: Mock }
  menu: { setChecked: Mock }
  notifier: { show: Mock }
  window: { setExportProgress: Mock; setAgentBadge: Mock; showAndFocus: Mock }
  recents: { list: Mock; push: Mock; clear: Mock }
  openFile: { send: Mock }
} {
  const fs = {
    readFileText: vi.fn(),
    writeFileText: vi.fn(),
    replaceFile: vi.fn(),
    writeFileTextExclusive: vi.fn(),
    listFileNames: vi.fn(),
    unlink: vi.fn(),
    rm: vi.fn(),
    mkdirSync: vi.fn(),
    stat: vi.fn().mockResolvedValue(null),
  }
  const dialogs = {
    hasWindow: vi.fn(() => true),
    showOpenDialog: vi.fn().mockResolvedValue(null),
    showSaveDialog: vi.fn().mockResolvedValue(null),
  }
  const system = {
    getPath: vi.fn((name: string) => (name === "documents" ? "/Documents" : "/UserData")),
    shell: "/bin/zsh",
    openExternal: vi.fn(),
    getAccentColor: vi.fn(() => DEFAULT_ACCENT),
  }
  const pty = {
    isRunning: vi.fn(() => true),
    start: vi.fn(),
    stop: vi.fn(),
    write: vi.fn(),
    resize: vi.fn(),
  }
  const runs = {
    start: vi.fn(),
    kill: vi.fn(),
    isRunning: vi.fn(() => false),
  }
  const send = vi.fn()
  const updater = {
    checkForUpdates: vi.fn(),
    downloadAndInstall: vi.fn(),
  }
  const theme = {
    setThemeSource: vi.fn(),
  }
  const menu = {
    setChecked: vi.fn(),
  }
  const notifier = {
    show: vi.fn(),
  }
  const window = {
    setExportProgress: vi.fn(),
    setAgentBadge: vi.fn(),
    showAndFocus: vi.fn(),
  }
  const recents = {
    list: vi.fn(() => []),
    push: vi.fn(),
    clear: vi.fn(),
  }
  const openFile = {
    send: vi.fn(),
  }
  return {
    fs,
    dialogs,
    system,
    pty,
    runs,
    send,
    updater,
    theme,
    menu,
    notifier,
    window,
    recents,
    openFile,
    authorizer: new PathAuthorizer(path.join("/Documents", "Underleaf"), "/UserData"),
    runsDir: path.join("/Documents", "Underleaf", "Runs"),
    ...overrides,
  }
}

export function denyAllAuthorizer(): PathAuthorizer {
  return new PathAuthorizer(path.join("/auth-docs", "Underleaf"), "/auth-userdata")
}
