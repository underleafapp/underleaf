import type { CommandContext, FileSystemPort } from "../command-context.ts"

const queues = new WeakMap<FileSystemPort, Map<string, Promise<void>>>()
export async function coordinateFile<T>(ctx: CommandContext, filePath: string, operation: () => Promise<T>): Promise<T> {
  if (ctx.fs.withFileLock) return ctx.fs.withFileLock(filePath, operation)
  const queue = queues.get(ctx.fs) ?? new Map<string, Promise<void>>()
  queues.set(ctx.fs, queue)
  const previous = queue.get(filePath) ?? Promise.resolve()
  const result = previous.then(operation)
  const tail = result.then(() => undefined, () => undefined)
  queue.set(filePath, tail)
  try { return await result } finally { if (queue.get(filePath) === tail) queue.delete(filePath) }
}
