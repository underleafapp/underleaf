import { COMMANDS, dispatch, type CommandContext } from "./commands.ts"

export interface IpcEventLike {
  sender: unknown
}

export interface IpcPort {
  handle(
    channel: string,
    listener: (event: IpcEventLike, cmd: unknown, args: unknown) => Promise<unknown>,
  ): void
}

/**
 * Wires the "desktop:invoke" handler. Only the trusted renderer webContents may
 * issue commands; every command must be whitelisted in COMMANDS before it is
 * dispatched. Returns the handler so callers can remove it if needed.
 */
export function registerIpcHandlers(
  ipc: IpcPort,
  ctx: CommandContext,
  getTrustedSender: () => unknown,
): void {
  ipc.handle("desktop:invoke", async (event, cmd, args) => {
    const trusted = getTrustedSender()
    if (!trusted || event.sender !== trusted) {
      throw new Error("Rejected: unexpected IPC sender")
    }
    if (typeof cmd !== "string" || !COMMANDS.has(cmd)) {
      throw new Error(`Unknown command: ${String(cmd)}`)
    }
    const recordArgs =
      args != null && typeof args === "object" ? (args as Record<string, unknown>) : undefined
    try {
      return await dispatch(ctx, cmd, recordArgs)
    } catch (err) {
      if (err instanceof Error) throw err
      throw new Error(String(err))
    }
  })
}
