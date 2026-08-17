import { describe, it, expect, vi } from "vitest"
import { registerIpcHandlers, type IpcEventLike, type IpcPort } from "./ipc.ts"
import { PathAuthorizer, type CommandContext } from "./commands.ts"

function makeCtx(): CommandContext {
  return {
    fs: {
      readFileText: vi.fn(),
      writeFileText: vi.fn(),
      listFileNames: vi.fn(),
      unlink: vi.fn(),
      rm: vi.fn(),
      mkdirSync: vi.fn(),
      stat: vi.fn().mockResolvedValue(null),
    },
    dialogs: {
      hasWindow: vi.fn(() => true),
      showOpenDialog: vi.fn().mockResolvedValue(null),
      showSaveDialog: vi.fn().mockResolvedValue(null),
    },
    system: {
      getPath: vi.fn((name: string) => (name === "documents" ? "/Documents" : "/UserData")),
      shell: "/bin/zsh",
      openExternal: vi.fn(),
      getAccentColor: vi.fn(() => "#0a84ff"),
    },
    pty: {
      isRunning: vi.fn(() => true),
      start: vi.fn(),
      stop: vi.fn(),
      write: vi.fn(),
      resize: vi.fn(),
    },
    runs: {
      start: vi.fn(),
      kill: vi.fn(),
      isRunning: vi.fn(() => false),
    },
    send: vi.fn(),
    updater: {
      checkForUpdates: vi.fn(),
      downloadAndInstall: vi.fn(),
    },
    theme: {
      setThemeSource: vi.fn(),
    },
    menu: {
      setChecked: vi.fn(),
    },
    notifier: {
      show: vi.fn(),
    },
    window: {
      setExportProgress: vi.fn(),
      setAgentBadge: vi.fn(),
      showAndFocus: vi.fn(),
    },
    recents: {
      list: vi.fn(() => []),
      push: vi.fn(),
      clear: vi.fn(),
    },
    openFile: {
      send: vi.fn(),
    },
    authorizer: new PathAuthorizer("/Documents/Underleaf", "/UserData"),
    runsDir: "/Documents/Underleaf/Runs",
  }
}

interface Handler {
  (event: IpcEventLike, cmd: unknown, args: unknown): Promise<unknown>
}

function makeIpc(): { ipc: IpcPort; invoke: (event: IpcEventLike, cmd: unknown, args: unknown) => Promise<unknown>; registered: string[] } {
  let handler: Handler | null = null
  const registered: string[] = []
  const ipc: IpcPort = {
    handle: (channel, listener) => {
      registered.push(channel)
      handler = listener as Handler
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

const trustedSender = { webContents: true }

describe("registerIpcHandlers", () => {
  it("registers the desktop:invoke channel", () => {
    const { ipc, registered } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    expect(registered).toEqual(["desktop:invoke"])
  })

  it("rejects when there is no trusted window", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => null)
    await expect(invoke({ sender: trustedSender }, "get_documents_dir", undefined)).rejects.toThrow(
      "Rejected: unexpected IPC sender",
    )
  })

  it("rejects when the sender is not the trusted webContents", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: { evil: true } }, "get_documents_dir", undefined)).rejects.toThrow(
      "Rejected: unexpected IPC sender",
    )
  })

  it("rejects commands outside the whitelist", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: trustedSender }, "rm_rf", undefined)).rejects.toThrow(
      "Unknown command: rm_rf",
    )
    await expect(invoke({ sender: trustedSender }, 42, undefined)).rejects.toThrow(
      "Unknown command: 42",
    )
  })

  it("rejects symbol, object, and empty-string commands", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: trustedSender }, Symbol("cmd"), undefined)).rejects.toThrow(
      "Unknown command: Symbol(cmd)",
    )
    await expect(invoke({ sender: trustedSender }, { cmd: "read_underleaf_file" }, undefined)).rejects.toThrow(
      "Unknown command: [object Object]",
    )
    await expect(invoke({ sender: trustedSender }, "", undefined)).rejects.toThrow("Unknown command: ")
  })

  it("rejects when the trusted-sender getter itself throws", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => {
      throw new Error("no webContents")
    })
    await expect(invoke({ sender: trustedSender }, "get_documents_dir", undefined)).rejects.toThrow(
      "no webContents",
    )
  })

  it("passes array args through and lets commands validate them", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(
      invoke({ sender: trustedSender }, "read_underleaf_file", ["/x.underleaf"]),
    ).rejects.toThrow('Missing or invalid "path" argument')
  })

  it("wraps non-Error command rejections of any primitive", async () => {
    for (const thrown of ["boom", 42, undefined, null]) {
      const { ipc, invoke } = makeIpc()
      const ctx = makeCtx()
      ctx.menu.setChecked = vi.fn().mockImplementation(() => {
        throw thrown
      })
      registerIpcHandlers(ipc, ctx, () => trustedSender)
      await expect(
        invoke({ sender: trustedSender }, "set_menu_state", { state: { x: true } }),
      ).rejects.toThrow(String(thrown))
    }
  })

  it("dispatches whitelisted commands from the trusted sender", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: trustedSender }, "get_documents_dir", undefined)).resolves.toBe(
      "/Documents/Underleaf",
    )
  })

  it("coerces non-object args to undefined", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: trustedSender }, "save_file_dialog", "nonsense")).resolves.toBeNull()
  })

  it("propagates command errors to the renderer", async () => {
    const { ipc, invoke } = makeIpc()
    registerIpcHandlers(ipc, makeCtx(), () => trustedSender)
    await expect(invoke({ sender: trustedSender }, "read_underleaf_file", { path: "/etc/passwd" })).rejects.toThrow(
      "Access denied",
    )
  })

  it("wraps a non-Error command rejection into an Error", async () => {
    const { ipc, invoke } = makeIpc()
    const ctx = makeCtx()
    ctx.menu.setChecked = vi.fn().mockImplementation(() => {
      throw "boom"
    })
    registerIpcHandlers(ipc, ctx, () => trustedSender)
    await expect(
      invoke({ sender: trustedSender }, "set_menu_state", { state: { "menu.edit.undo": true } }),
    ).rejects.toThrow("boom")
  })
})
