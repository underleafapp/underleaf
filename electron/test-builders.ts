import { PathAuthorizer, type CommandContext } from "./command-context.ts"
import type { IpcEventLike, IpcPort } from "./ipc.ts"

type IpcHandler = Parameters<IpcPort["handle"]>[1]

/** Complete no-op command context for tests that only exercise routing. */
export function createTestCommandContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    fs: {
      readFileText: async () => "",
      writeFileText: async () => undefined,
      replaceFile: async () => undefined,
      listFileNames: async () => [],
      unlink: async () => undefined,
      rm: async () => undefined,
      mkdirSync: () => undefined,
      stat: async () => null,
    },
    dialogs: {
      hasWindow: () => true,
      showOpenDialog: async () => null,
      showSaveDialog: async () => null,
    },
    system: {
      getPath: (name) => name === "documents" ? "/Documents" : "/UserData",
      shell: "/bin/sh",
      openExternal: async () => undefined,
      getAccentColor: () => "#0a84ff",
    },
    pty: {
      isRunning: () => false,
      start: () => undefined,
      stop: () => undefined,
      write: () => undefined,
      resize: () => undefined,
    },
    runs: {
      start: () => undefined,
      kill: () => undefined,
      isRunning: () => false,
    },
    send: () => undefined,
    updater: {
      checkForUpdates: async () => null,
      downloadAndInstall: async () => undefined,
    },
    theme: { setThemeSource: () => undefined },
    menu: { setChecked: () => undefined },
    notifier: { show: () => undefined },
    window: {
      setExportProgress: () => undefined,
      setAgentBadge: () => undefined,
      showAndFocus: () => undefined,
    },
    recents: {
      list: () => [],
      push: () => undefined,
      clear: () => undefined,
    },
    openFile: { send: () => undefined },
    authorizer: new PathAuthorizer("/Documents/Underleaf", "/UserData"),
    runsDir: "/Documents/Underleaf/Runs",
    ...overrides,
  }
}

export interface IpcTestHarness {
  ipc: IpcPort
  registered: string[]
  invoke(event: IpcEventLike, cmd: unknown, args: unknown): Promise<unknown>
}

/** Typed IPC port harness; no listener casts are needed in IPC tests. */
export function createTestIpc(): IpcTestHarness {
  let handler: IpcHandler | null = null
  const registered: string[] = []
  const ipc: IpcPort = {
    handle: (channel, listener) => {
      registered.push(channel)
      handler = listener
    },
  }
  return {
    ipc,
    registered,
    invoke: (event, cmd, args) => {
      if (!handler) throw new Error("no handler registered")
      return handler(event, cmd, args)
    },
  }
}
