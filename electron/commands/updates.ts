import type { CommandContext } from "../command-context.ts"

export async function checkForUpdates(
  ctx: CommandContext,
): Promise<{ available: boolean; version: string | null }> {
  try {
    const result = await ctx.updater.checkForUpdates()
    if (!result) {
      return { available: false, version: null }
    }
    return { available: true, version: result.version }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`Failed to check for updates: ${message}`)
  }
}

export async function installUpdate(ctx: CommandContext): Promise<void> {
  try {
    await ctx.updater.downloadAndInstall()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`Failed to install update: ${message}`)
  }
}
