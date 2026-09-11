export interface CompensatingR2Write {
  /** Mark an object as unreachable until the caller commits its pointer. */
  track(objectKey: string): void
  /** Drop all tracked objects after a successful durable pointer write. */
  commit(): void
  /** Delete tracked objects and forget them, used on errors or CAS loss. */
  rollback(): Promise<void>
}

/**
 * Track immutable R2 objects written before their D1 pointer is durable.
 * Cleanup is best-effort and never hides the original operation failure.
 */
export function createCompensatingR2Write(
  bucket: R2Bucket,
  onCleanupError?: (objectKey: string, error: unknown) => void,
): CompensatingR2Write {
  const pending = new Set<string>()
  return {
    track(objectKey) {
      pending.add(objectKey)
    },
    commit() {
      pending.clear()
    },
    async rollback() {
      const objectKeys = [...pending]
      pending.clear()
      await Promise.all(objectKeys.map(async (objectKey) => {
        try {
          await bucket.delete(objectKey)
        } catch (error) {
          onCleanupError?.(objectKey, error)
        }
      }))
    },
  }
}

/** Execute a write-then-pointer operation with automatic compensation. */
export async function withCompensatingR2Write<T>(
  bucket: R2Bucket,
  operation: (write: CompensatingR2Write) => Promise<T>,
  onCleanupError?: (objectKey: string, error: unknown) => void,
): Promise<T> {
  const write = createCompensatingR2Write(bucket, onCleanupError)
  try {
    const result = await operation(write)
    write.commit()
    return result
  } catch (error) {
    await write.rollback()
    throw error
  }
}
