import path from "node:path"
import { randomUUID } from "node:crypto"
import { type CommandContext, errorMessage } from "../command-context.ts"
import { coordinateFile } from "./file-coordination.ts"

export async function readUnderleafFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string> {
  const filePath = ctx.authorizer.require(args, "path")
  try {
    return await ctx.fs.readFileText(filePath)
  } catch (err) {
    throw new Error(`Failed to read file: ${errorMessage(err)}`)
  }
}

export async function writeUnderleafFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const filePath = ctx.authorizer.require(args, "path")
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  return coordinateFile(ctx, filePath, async () => {
    if (args?.exclusive === true) {
      if (!ctx.fs.writeFileTextExclusive) {
        if (await ctx.fs.stat(filePath)) throw new Error("EEXIST: document already exists")
        await ctx.fs.writeFileText(filePath, data)
      } else await ctx.fs.writeFileTextExclusive(filePath, data)
      return
    }
    if (typeof args?.expectedContent === "string") {
      let existing: string
      try { existing = await ctx.fs.readFileText(filePath) } catch { throw new Error("LOCAL_VERSION_CONFLICT: document was removed or cannot be read") }
      if (existing !== args.expectedContent) throw new Error("LOCAL_VERSION_CONFLICT: document was modified by another writer")
    }
    // Never truncate the only durable document before its replacement is fully
    // written. rename is atomic on the application's supported local filesystems.
    const temporaryPath = path.join(
      path.dirname(filePath),
      `.${path.basename(filePath)}.${randomUUID()}.tmp`,
    )
    let temporaryWritten = false
    try {
      await ctx.fs.writeFileText(temporaryPath, data)
      temporaryWritten = true
      await ctx.fs.replaceFile(temporaryPath, filePath)
    } catch (err) {
      if (temporaryWritten) {
        // A failed replacement leaves the original destination intact. Remove
        // only our private temp file, and keep the replacement failure primary.
        try {
          await ctx.fs.unlink(temporaryPath)
        } catch {
          // Preserve the replacement error; a stale temp file is recoverable.
        }
      }
      throw new Error(`Failed to write file: ${errorMessage(err)}`)
    }
  })
}

export function getDocumentsDir(ctx: CommandContext): string {
  const dir = path.join(ctx.system.getPath("documents"), "Underleaf")
  ctx.fs.mkdirSync(dir)
  return dir
}

export async function listDirectory(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string[]> {
  const dir = ctx.authorizer.require(args, "path")
  const names = await ctx.fs.listFileNames(dir)
  return names
    .filter((name): name is string => typeof name === "string")
    .filter((name) => name.toLowerCase().endsWith(".underleaf"))
    .map((name) => path.join(dir, name))
}

export async function createDirectory(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const dirPath = ctx.authorizer.require(args, "path")
  try {
    ctx.fs.mkdirSync(dirPath)
  } catch (err) {
    throw new Error(`Failed to create directory: ${errorMessage(err)}`)
  }
}

export async function moveFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const sourcePath = ctx.authorizer.require(args, "source")
  const destPath = ctx.authorizer.require(args, "destination")
  if (sourcePath === destPath) return
  const sourceVersions = sourcePath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
  const destVersions = destPath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
  const locks = [...new Set([sourcePath, destPath, sourceVersions, destVersions])].sort()
  const perform = async () => {
    let primaryStaged = false
    let historyStaged = false
    let sourceRemoved = false
    let data: string | undefined
    try {
      if (await ctx.fs.stat(destPath) || await ctx.fs.stat(destVersions)) throw new Error("destination already exists")
      data = await ctx.fs.readFileText(sourcePath)
      const history = await ctx.fs.stat(sourceVersions)
      let historyData: string | undefined
      if (history?.isFile) {
        const snapshots = JSON.parse(await ctx.fs.readFileText(sourceVersions)) as Array<Record<string, unknown>>
        if (!Array.isArray(snapshots)) throw new Error("Invalid version sidecar")
        historyData = JSON.stringify(snapshots.map(snapshot => ({ ...snapshot, draftId: destPath })), null, 2)
      }
      const stage = ctx.fs.writeFileTextExclusive?.bind(ctx.fs) ?? ctx.fs.writeFileText.bind(ctx.fs)
      await stage(destPath, data)
      primaryStaged = true
      if (historyData !== undefined) { await stage(destVersions, historyData); historyStaged = true }
      // Both recoverable destination copies exist before either source goes.
      await ctx.fs.unlink(sourcePath)
      sourceRemoved = true
      if (historyData !== undefined) await ctx.fs.unlink(sourceVersions)
    } catch (error) {
      // If history removal fails, restore the original primary exclusively.
      // Retain the complete destination if restoration itself fails.
      if (sourceRemoved && data !== undefined && ctx.fs.writeFileTextExclusive) {
        try { await ctx.fs.writeFileTextExclusive(sourcePath, data); sourceRemoved = false } catch { /* Destination remains recoverable. */ }
      }
      if (!sourceRemoved) {
        if (historyStaged) await ctx.fs.unlink(destVersions).catch(() => undefined)
        if (primaryStaged) await ctx.fs.unlink(destPath).catch(() => undefined)
      }
      throw new Error(`Failed to move file: ${errorMessage(error)}`)
    }
  }
  const lock = (index: number): Promise<void> => index === locks.length ? perform() : coordinateFile(ctx, locks[index], () => lock(index + 1))
  return lock(0)
}

export async function deleteFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const filePath = ctx.authorizer.require(args, "path")
  return coordinateFile(ctx, filePath, async () => {
    const history = filePath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
    try {
      // Delete historical contents as part of permanent document deletion.
      await coordinateFile(ctx, history, async () => {
        if (await ctx.fs.stat(history)) await ctx.fs.unlink(history)
      })
      await ctx.fs.unlink(filePath)
    } catch (err) {
      throw new Error(`Failed to delete file: ${errorMessage(err)}`)
    }
  })
}
