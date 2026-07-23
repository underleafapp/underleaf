import { vi } from "vitest"

let globalStores = new Map<string, { keyPath: string; data: Map<string, unknown> }>()
let dbVersion = 1
let failNextOpen = false
let failNextRequest = false
let quotaExceeded = false

export function resetMockIdb() {
  globalStores = new Map()
  dbVersion = 1
  failNextOpen = false
  failNextRequest = false
  quotaExceeded = false
}

export function setFailNextOpen(fail: boolean) {
  failNextOpen = fail
}

export function setFailNextRequest(fail: boolean) {
  failNextRequest = fail
}

export function setQuotaExceeded(exceeded: boolean) {
  quotaExceeded = exceeded
}

export function hasStore(name: string): boolean {
  return globalStores.has(name)
}

export function getStoreKeys(name: string): string[] {
  return Array.from(globalStores.get(name)?.data.keys() ?? [])
}

export function getStoreValues<T>(name: string): T[] {
  return Array.from(globalStores.get(name)?.data.values() ?? []) as T[]
}

export function seedStore(name: string, key: string, value: unknown) {
  const store = globalStores.get(name)
  if (store) {
    store.data.set(key, value)
  }
}

function createRequest<T>(result: T): IDBRequest<T> {
  let successHandler: ((e: Event) => void) | null = null
  let errorHandler: ((e: Event) => void) | null = null

  const req: IDBRequest<T> = {
    result,
    error: null as DOMException | null,
    source: null as unknown as IDBObjectStore | IDBIndex | IDBCursor,
    transaction: null,
    readyState: "done",
    get onsuccess() { return successHandler },
    set onsuccess(fn) { successHandler = fn },
    get onerror() { return errorHandler },
    set onerror(fn) { errorHandler = fn },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }

  setTimeout(() => {
    if (failNextRequest) {
      failNextRequest = false
      Object.defineProperty(req, "error", {
        value: new DOMException("Mock error", "TransactionInactiveError"),
      })
      errorHandler?.(new Event("error"))
    } else if (quotaExceeded) {
      quotaExceeded = false
      Object.defineProperty(req, "error", {
        value: new DOMException("Quota exceeded", "QuotaExceededError"),
      })
      errorHandler?.(new Event("error"))
    } else {
      successHandler?.(new Event("success"))
    }
  }, 0)

  return req
}

function ensureStore(name: string, keyPath: string): void {
  if (!globalStores.has(name)) {
    globalStores.set(name, { keyPath, data: new Map() })
  }
}

function domStringList(items: string[]): DOMStringList {
  return {
    length: items.length,
    contains: (s: string) => items.includes(s),
    item: (i: number) => items[i] ?? null,
    [Symbol.iterator]() { return items[Symbol.iterator]() },
  }
}

function createObjectStore(name: string): IDBObjectStore {
  const state = globalStores.get(name)!
  const store = {} as IDBObjectStore

  Object.defineProperties(store, {
    name: { value: name, writable: false },
    keyPath: { value: state.keyPath, writable: false },
    indexNames: { value: domStringList([]), writable: false },
    transaction: { value: null!, writable: false },
    autoIncrement: { value: false, writable: false },
  })

  store.put = (value: unknown, key?: IDBValidKey) => {
    const k = key ?? (value as Record<string, unknown>)[state.keyPath] as string
    state.data.set(String(k), value)
    return createRequest(k as IDBValidKey)
  }

  store.get = (key: IDBValidKey) => {
    return createRequest(state.data.get(String(key)))
  }

  store.getKey = (key: IDBValidKey | IDBKeyRange) => {
    const value = state.data.get(String(key))
    return createRequest(value !== undefined ? (key as IDBValidKey) : undefined)
  }

  store.getAll = (_query?: IDBValidKey | IDBKeyRange | null, count?: number) => {
    let values = Array.from(state.data.values())
    if (count !== undefined && count < values.length) values = values.slice(0, count)
    return createRequest(values)
  }

  store.getAllKeys = (_query?: IDBValidKey | IDBKeyRange | null, count?: number) => {
    let keys = Array.from(state.data.keys())
    if (count !== undefined && count < keys.length) keys = keys.slice(0, count)
    return createRequest(keys as IDBValidKey[])
  }

  store.delete = (key: IDBValidKey | IDBKeyRange) => {
    state.data.delete(String(key))
    return createRequest(undefined)
  }

  store.add = (value: unknown, key?: IDBValidKey) => {
    const k = key ?? (value as Record<string, unknown>)[state.keyPath] as string
    state.data.set(String(k), value)
    return createRequest(k as IDBValidKey)
  }

  store.clear = () => {
    state.data.clear()
    return createRequest(undefined)
  }

  store.count = (key?: IDBValidKey | IDBKeyRange) => {
    if (key) return createRequest(state.data.has(String(key)) ? 1 : 0)
    return createRequest(state.data.size)
  }

  store.index = () => { throw new Error("Not implemented") }
  store.createIndex = () => { throw new Error("Not implemented") }
  store.deleteIndex = () => { throw new Error("Not implemented") }
  store.openCursor = () => { throw new Error("Not implemented") }
  store.openKeyCursor = () => { throw new Error("Not implemented") }

  return store
}

function createTransaction(storeNames: string[], mode: IDBTransactionMode): IDBTransaction {
  let done = false
  let completeHandler: ((e: Event) => void) | null = null
  let errorHandler: ((e: Event) => void) | null = null

  const tx: IDBTransaction = {
    db: null!,
    mode,
    objectStoreNames: domStringList(storeNames),
    error: null,
    durability: "default",
    onabort: null,
    get oncomplete() { return completeHandler },
    set oncomplete(fn) { completeHandler = fn },
    get onerror() { return errorHandler },
    set onerror(fn) { errorHandler = fn },
    abort(): void {
      done = true
      this.onabort?.(new Event("abort"))
    },
    commit(): void {
      done = true
      completeHandler?.(new Event("complete"))
    },
    objectStore(name: string): IDBObjectStore {
      if (done) throw new DOMException("Transaction already finished", "TransactionInactiveError")
      ensureStore(name, "id")
      return createObjectStore(name)
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }
  return tx
}

function createOpenDBRequest(): IDBOpenDBRequest {
  let successHandler: ((e: Event) => void) | null = null
  let errorHandler: ((e: Event) => void) | null = null
  let upgradeHandler: ((e: Event) => void) | null = null

  const req: IDBOpenDBRequest = {
    result: null! as IDBDatabase,
    error: null as DOMException | null,
    source: null as unknown as IDBObjectStore | IDBIndex | IDBCursor,
    transaction: null,
    readyState: "pending",
    onblocked: null,
    get onsuccess() { return successHandler },
    set onsuccess(fn) { successHandler = fn },
    get onerror() { return errorHandler },
    set onerror(fn) { errorHandler = fn },
    get onupgradeneeded() { return upgradeHandler },
    set onupgradeneeded(fn) { upgradeHandler = fn },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }

  setTimeout(() => {
    if (failNextOpen) {
      failNextOpen = false
      Object.defineProperty(req, "error", {
        value: new DOMException("Mock open error", "OpenError"),
      })
      errorHandler?.(new Event("error"))
      return
    }

    const db: IDBDatabase = {
      name: "underleaf-test",
      version: dbVersion,
      objectStoreNames: domStringList(Array.from(globalStores.keys())),
      onabort: null,
      onclose: null,
      onerror: null,
      onversionchange: null,
      close() {},
      createObjectStore(name: string, options?: IDBObjectStoreParameters): IDBObjectStore {
        const keyPath = options?.keyPath as string ?? "id"
        ensureStore(name, keyPath)
        return createObjectStore(name)
      },
      deleteObjectStore(name: string): void {
        globalStores.delete(name)
      },
      transaction(storeNames: string | string[], mode?: IDBTransactionMode): IDBTransaction {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames]
        return createTransaction(names, mode ?? "readonly")
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }

    Object.defineProperty(req, "result", { value: db })
    Object.defineProperty(req, "readyState", { value: "done" })

    upgradeHandler?.(new Event("upgradeneeded"))
    successHandler?.(new Event("success"))
  }, 0)

  return req
}

export function installMockIdb() {
  Object.defineProperty(globalThis, "indexedDB", {
    value: {
      open(_name: string, version?: number): IDBOpenDBRequest {
        dbVersion = version ?? 1
        return createOpenDBRequest()
      },
      deleteDatabase(_name: string): IDBRequest<undefined> {
        globalStores.clear()
        return createRequest(undefined)
      },
      cmp(a: IDBValidKey, b: IDBValidKey): number {
        return String(a).localeCompare(String(b))
      },
      databases(): Promise<IDBDatabaseInfo[]> {
        return Promise.resolve([])
      },
    },
    writable: true,
    configurable: true,
  })
}
