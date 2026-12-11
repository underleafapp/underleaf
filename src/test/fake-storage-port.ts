import type { StoragePort } from "@/lib/browser-ports"

export interface FakeStoragePort extends StoragePort {
  snapshot(): ReadonlyMap<string, string>
}

export function createFakeStoragePort(initial: Record<string, string> = {}): FakeStoragePort {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
    snapshot: () => new Map(values),
  }
}
