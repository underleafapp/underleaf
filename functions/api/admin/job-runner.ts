export interface AdminJobCheckpoint<Cursor> {
  cursor: Cursor | null
  done: boolean
}

export interface AdminJobItemContext {
  dryRun: boolean
  key: string
}

export interface AdminJobItemResult<Metrics extends Record<string, number>> {
  metrics?: Partial<Metrics>
}

export interface AdminJobPage<Item, Cursor> {
  items: readonly Item[]
  nextCursor: Cursor | null
  done: boolean
}

export interface RunAdminJobOptions<Item, Cursor, Metrics extends Record<string, number>> {
  cursor: Cursor | undefined
  limit: number
  dryRun: boolean
  list: (cursor: Cursor | undefined, limit: number) => Promise<AdminJobPage<Item, Cursor>>
  key: (item: Item) => string
  process: (item: Item, context: AdminJobItemContext) => Promise<AdminJobItemResult<Metrics>>
}

export interface AdminJobRunResult<Cursor, Metrics extends Record<string, number>> {
  checkpoint: AdminJobCheckpoint<Cursor>
  metrics: Metrics & { processed: number; deduped: number }
}

/** Parse opaque provider cursors without allowing unbounded request memory. */
export function boundedCursor(value: unknown, maxLength: number): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength ? value : undefined
}

/**
 * Run one bounded admin page. The returned checkpoint is safe to persist or
 * hand back to an operator for resume; duplicate item keys are ignored within
 * a page so a repeated provider page cannot apply a repair twice.
 */
export async function runAdminJob<Item, Cursor, Metrics extends Record<string, number>>(
  options: RunAdminJobOptions<Item, Cursor, Metrics>,
): Promise<AdminJobRunResult<Cursor, Metrics>> {
  if (!Number.isInteger(options.limit) || options.limit < 1) throw new Error("Admin job limit must be positive")
  const page = await options.list(options.cursor, options.limit)
  const metrics: Record<string, number> & { processed: number; deduped: number } = { processed: 0, deduped: 0 }
  const seen = new Set<string>()

  for (const item of page.items) {
    const key = options.key(item)
    if (seen.has(key)) {
      metrics.deduped += 1
      continue
    }
    seen.add(key)
    metrics.processed += 1
    const result = await options.process(item, { dryRun: options.dryRun, key })
    for (const [name, value] of Object.entries(result.metrics ?? {})) {
      const current = metrics[name] ?? 0
      metrics[name] = current + (typeof value === "number" ? value : 0)
    }
  }

  return {
    checkpoint: { cursor: page.done ? null : page.nextCursor, done: page.done },
    metrics: metrics as Metrics & { processed: number; deduped: number },
  }
}
