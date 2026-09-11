export interface RecentsStorage {
  read(): string | null
  write(value: string): void
  addRecentDocument?(filePath: string): void
  clearRecentDocuments?(): void
}

export interface RecentsStore {
  list(): string[]
  push(filePath: string): void
  clear(): void
}

export interface RecentsStoreOptions {
  maxEntries?: number
  resolve?: (filePath: string) => string
  onChange?: (entries: readonly string[]) => void
}

/**
 * Owns the small, best-effort native recent-document index. Keeping the file
 * format and capping policy here prevents window/menu lifecycle code from
 * reaching into the filesystem.
 */
export function createRecentsStore(
  storage: RecentsStorage,
  options: RecentsStoreOptions = {},
): RecentsStore {
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 10))
  const resolve = options.resolve ?? ((filePath: string) => filePath)
  let entries = load(storage)

  const persist = () => {
    try {
      storage.write(JSON.stringify(entries, null, 2))
    } catch {
      // Recents are a convenience; a read-only or unwritable profile should
      // never prevent the editor from starting.
    }
    options.onChange?.(entries)
  }

  return {
    list: () => [...entries],
    push: (filePath) => {
      const resolved = resolve(filePath)
      if (entries[0] === resolved) return
      entries = [resolved, ...entries.filter((entry) => entry !== resolved)].slice(0, maxEntries)
      try {
        storage.addRecentDocument?.(resolved)
      } catch {
        // Electron's native recent list is also best effort.
      }
      persist()
    },
    clear: () => {
      entries = []
      try {
        storage.clearRecentDocuments?.()
      } catch {
        // Keep the in-memory list clear even if the native API is unavailable.
      }
      persist()
    },
  }
}

function load(storage: RecentsStorage): string[] {
  try {
    const raw = storage.read()
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : []
  } catch {
    return []
  }
}
