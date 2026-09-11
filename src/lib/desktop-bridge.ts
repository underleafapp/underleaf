import { isDesktop, type UnderleafDesktopApi } from "./desktop-env"
import type {
  DesktopCommand,
  DesktopCommandArgs,
  DesktopCommandResult,
  DesktopEventChannel,
  DesktopEventPayload,
} from "./desktop-contract"

function getApi(): UnderleafDesktopApi | null {
  if (!isDesktop()) return null
  return window.underleafDesktop ?? null
}

export async function invoke<C extends DesktopCommand>(
  cmd: C,
  args?: DesktopCommandArgs<C>,
): Promise<DesktopCommandResult<C>>
/** Backward-compatible result override for code that intentionally validates a response itself. */
export async function invoke<T = unknown>(
  cmd: DesktopCommand,
  args?: unknown,
): Promise<T>
export async function invoke<C extends DesktopCommand, T = never>(
  cmd: C,
  args?: DesktopCommandArgs<C>,
): Promise<DesktopCommandResult<C> | T> {
  const api = getApi()
  if (!api) throw new Error(`desktop.invoke("${cmd}") called outside the desktop app`)
  return api.invoke(cmd, args) as Promise<DesktopCommandResult<C> | T>
}

export function on<C extends DesktopEventChannel>(
  channel: C,
  callback: (payload: DesktopEventPayload<C>) => void,
): () => void {
  const api = getApi()
  if (!api) return () => {}
  return api.on(channel, callback)
}

export async function openExternal(url: string): Promise<void> {
  const api = getApi()
  if (!api) {
    // Do not give a third-party payment/help/documentation page a handle it
    // can use to navigate the editor tab.
    const popup = window.open(url, "_blank", "noopener,noreferrer")
    if (popup) popup.opener = null
    return
  }
  return api.openExternal(url)
}

/** Tell Electron that the renderer has installed its one-time auth callback listener. */
export async function authListenerReady(): Promise<void> {
  const api = getApi()
  if (api) await api.authListenerReady()
}
