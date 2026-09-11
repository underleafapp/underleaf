/**
 * Small browser capability ports. Feature code can depend on these contracts
 * while tests and non-browser hosts inject deterministic implementations.
 */

export interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">

export function createStoragePort(storage?: StorageLike | null): StoragePort {
  let target = storage ?? null
  if (!target && typeof window !== "undefined") {
    try {
      target = window.localStorage
    } catch {
      target = null
    }
  }
  return {
    getItem(key) {
      try {
        return target?.getItem(key) ?? null
      } catch {
        return null
      }
    },
    setItem(key, value) {
      try {
        target?.setItem(key, value)
      } catch {
        // Storage may be unavailable in private browsing or sandboxed frames.
      }
    },
    removeItem(key) {
      try {
        target?.removeItem(key)
      } catch {
        // Storage may be unavailable in private browsing or sandboxed frames.
      }
    },
  }
}

/** Create a safe adapter for sessionStorage without exposing it to features. */
export function createSessionStoragePort(): StoragePort {
  let storage: StorageLike | null = null
  if (typeof window !== "undefined") {
    try {
      storage = window.sessionStorage
    } catch {
      storage = null
    }
  }
  return createStoragePort(storage)
}

export interface OnlinePort {
  isOnline(): boolean
  subscribe(listener: () => void): () => void
}

type OnlineTarget = {
  navigator?: Pick<Navigator, "onLine">
  addEventListener?: (type: "online" | "offline", listener: EventListener) => void
  removeEventListener?: (type: "online" | "offline", listener: EventListener) => void
}

export function createOnlinePort(target?: OnlineTarget | null): OnlinePort {
  const source = target ?? (typeof window !== "undefined" ? window : null)
  return {
    isOnline: () => source?.navigator?.onLine !== false,
    subscribe(listener) {
      if (!source?.addEventListener || !source.removeEventListener) return () => undefined
      const handler: EventListener = () => listener()
      source.addEventListener("online", handler)
      source.addEventListener("offline", handler)
      return () => {
        source.removeEventListener?.("online", handler)
        source.removeEventListener?.("offline", handler)
      }
    },
  }
}

export interface ClipboardPort {
  writeText(text: string): Promise<void>
}

type ClipboardLike = { writeText?: (text: string) => Promise<void> }

export function createClipboardPort(clipboard?: ClipboardLike | null): ClipboardPort {
  const target = clipboard ?? (typeof navigator !== "undefined" ? navigator.clipboard : null)
  return {
    writeText(text) {
      if (!target?.writeText) return Promise.reject(new Error("Clipboard is unavailable"))
      return target.writeText(text)
    },
  }
}

export interface DownloadPort {
  downloadBlob(blob: Blob, filename: string): void
}

type DownloadAnchor = { href: string; download: string; click(): void }
type DownloadDocument = { createElement(tag: "a"): DownloadAnchor }
type DownloadUrl = { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void }

export interface DownloadDependencies {
  document?: DownloadDocument | null
  url?: DownloadUrl | null
  setTimeout?: (callback: () => void, delay: number) => unknown
}

export function createDownloadPort(dependencies: DownloadDependencies = {}): DownloadPort {
  const documentRef = dependencies.document ?? (typeof document !== "undefined" ? document as DownloadDocument : null)
  const urlRef = dependencies.url ?? (typeof URL !== "undefined" ? URL as DownloadUrl : null)
  const schedule = dependencies.setTimeout ?? ((callback, delay) => globalThis.setTimeout(callback, delay))
  return {
    downloadBlob(blob, filename) {
      if (!documentRef || !urlRef) return
      const url = urlRef.createObjectURL(blob)
      const anchor = documentRef.createElement("a")
      anchor.href = url
      anchor.download = filename
      anchor.click()
      schedule(() => urlRef.revokeObjectURL(url), 0)
    },
  }
}

export type PageLifecycleEvent = "visibilitychange" | "beforeunload" | "pagehide" | "online"
export type PageLifecycleListener = (event: Event) => void

export interface PageLifecyclePort {
  subscribe(event: PageLifecycleEvent, listener: PageLifecycleListener): () => void
}

type LifecycleTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">

export interface PageLifecycleDependencies {
  document?: LifecycleTarget | null
  window?: LifecycleTarget | null
}

export function createPageLifecyclePort(dependencies: PageLifecycleDependencies = {}): PageLifecyclePort {
  const documentRef = dependencies.document ?? (typeof document !== "undefined" ? document : null)
  const windowRef = dependencies.window ?? (typeof window !== "undefined" ? window : null)
  return {
    subscribe(event, listener) {
      const target = event === "visibilitychange" ? documentRef : windowRef
      if (!target) return () => undefined
      const handler: EventListener = (event) => listener(event)
      target.addEventListener(event, handler)
      return () => target.removeEventListener(event, handler)
    },
  }
}
