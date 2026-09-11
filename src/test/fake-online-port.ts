import type { OnlinePort } from "@/lib/browser-ports"

export interface FakeOnlinePort extends OnlinePort {
  setOnline(value: boolean): void
  listenerCount(): number
}

export function createFakeOnlinePort(initial: boolean): FakeOnlinePort {
  let online = initial
  const listeners = new Set<() => void>()
  return {
    isOnline: () => online,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setOnline(value) {
      online = value
      listeners.forEach((listener) => listener())
    },
    listenerCount: () => listeners.size,
  }
}
