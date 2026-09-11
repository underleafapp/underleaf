import { useMemo, useSyncExternalStore } from "react"
import { createOnlinePort, type OnlinePort } from "@/lib/browser-ports"

/**
 * Subscribe to browser connectivity without coupling feature components to
 * window, navigator, or event-listener globals. Tests and non-browser hosts
 * can provide an OnlinePort directly.
 */
export function useOnlineStatus(onlinePort?: OnlinePort): boolean {
  const port = useMemo(() => onlinePort ?? createOnlinePort(), [onlinePort])
  return useSyncExternalStore(port.subscribe, port.isOnline, () => true)
}
