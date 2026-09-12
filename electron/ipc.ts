import { dispatch, type CommandContext } from "./commands.ts"
import {
  DESKTOP_INVOKE_CHANNEL,
  isDesktopCommand,
} from "../src/lib/desktop-contract.ts"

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
 * issue commands; every command must be present in the shared contract before
 * it is dispatched. `dispatch` validates the command's argument and result
 * schemas before/after invoking its capability handler.
 */
export function registerIpcHandlers(
  ipc: IpcPort,
  ctx: CommandContext,
  getTrustedSender: () => unknown,
): void {
  ipc.handle(DESKTOP_INVOKE_CHANNEL, async (event, cmd, args) => {
    const trusted = getTrustedSender()
    if (!trusted || event.sender !== trusted) {
      throw new Error("Rejected: unexpected IPC sender")
    }
    if (!isDesktopCommand(cmd)) {
      throw new Error(`Unknown command: ${String(cmd)}`)
    }
    try {
      return await dispatch(ctx, cmd, args)
    } catch (err) {
      if (err instanceof Error) throw err
      throw new Error(String(err))
    }
  })
}
