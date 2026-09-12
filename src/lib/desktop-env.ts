import type {
  DesktopCommand,
  DesktopCommandArgs,
  DesktopCommandResult,
  DesktopEventChannel,
  DesktopEventPayload,
} from "./desktop-contract"
import type { DesktopCapabilities, DesktopUnsubscribe } from "./desktop-capabilities"

export interface UnderleafDesktopApi {
  invoke<C extends DesktopCommand>(
    cmd: C,
    args?: DesktopCommandArgs<C>,
  ): Promise<DesktopCommandResult<C>>
  on<C extends DesktopEventChannel>(
    channel: C,
    callback: (payload: DesktopEventPayload<C>) => void,
  ): DesktopUnsubscribe
  /** Typed feature capabilities. Generic invoke/on remain only for the editor's transitional boundary. */
  capabilities?: DesktopCapabilities
  openExternal(url: string): Promise<void>
  authListenerReady(): Promise<void>
  version?: string
  platform?: string
}

declare global {
  interface Window {
    underleafDesktop?: UnderleafDesktopApi
  }
}

export function isDesktop(): boolean {
  return typeof window !== "undefined" && typeof window.underleafDesktop !== "undefined"
}

export function isMacOS(): boolean {
  return isDesktop() && window.underleafDesktop?.platform === "darwin"
}
