import path from "node:path"
import { randomUUID } from "node:crypto"
import { type CommandContext, errorMessage } from "../command-context.ts"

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
  let names: string[]
  try {
    names = await ctx.fs.listFileNames(dir)
  } catch {
    return []
  }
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
  const sourceVersions = sourcePath.replace(/\.underleaf$/, "") + ".underleaf.versions"
  const destVersions = destPath.replace(/\.underleaf$/, "") + ".underleaf.versions"
  try {
    if (await ctx.fs.stat(destPath)) {
      throw new Error("destination already exists")
    }
    // Check both destinations before touching either source. Otherwise a
    // sidecar collision could leave the primary file moved while its version
    // history remains at the old path.
    const sourceVersionsStat = await ctx.fs.stat(sourceVersions)
    if (sourceVersionsStat && sourceVersionsStat.isFile && await ctx.fs.stat(destVersions)) {
      throw new Error("destination version sidecar already exists")
    }
    const data = await ctx.fs.readFileText(sourcePath)
    if (ctx.fs.writeFileTextExclusive) {
      await ctx.fs.writeFileTextExclusive(destPath, data)
    } else {
      // Test/fallback ports may not expose an exclusive primitive. Production
      // uses writeFileTextExclusive, which closes the check/write race.
      await ctx.fs.writeFileText(destPath, data)
    }
    await ctx.fs.unlink(sourcePath)

    // Also move version sidecar if exists
    if (sourceVersionsStat && sourceVersionsStat.isFile) {
      const vData = await ctx.fs.readFileText(sourceVersions)
      if (ctx.fs.writeFileTextExclusive) {
        await ctx.fs.writeFileTextExclusive(destVersions, vData)
      } else {
        await ctx.fs.writeFileText(destVersions, vData)
      }
      await ctx.fs.unlink(sourceVersions)
    }
  } catch (err) {
    throw new Error(`Failed to move file: ${errorMessage(err)}`)
  }
}

export async function deleteFile(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const filePath = ctx.authorizer.require(args, "path")
  try {
    await ctx.fs.unlink(filePath)
  } catch (err) {
    throw new Error(`Failed to delete file: ${errorMessage(err)}`)
  }
}
