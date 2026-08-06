import path from "node:path"
import type { CommandContext } from "./commands.ts"

export const OPEN_FILE_CHANNEL = "open-file-request"

export function isUnderleafPath(raw: unknown): raw is string {
  return typeof raw === "string" && raw.toLowerCase().endsWith(".underleaf")
}

export interface OpenFilePathOptions {
  /**
   * When true (OS-triggered opens: Finder double-click, file argument, Open
   * Recent), the path is trusted the same way a file picked from a dialog is.
   * When false (deep links, which any web page can craft), the path must
   * already be inside an authorized directory — it is never added on the
   * link's say-so.
   */
  trust: boolean
}

/**
 * Validates a candidate document path, authorizes it, records it in the
 * recents list, focuses the window, and forwards it to the renderer.
 * Returns false when the path was rejected so callers can react.
 */
export async function openFilePath(
  ctx: CommandContext,
  raw: unknown,
  opts: OpenFilePathOptions,
): Promise<boolean> {
  if (!isUnderleafPath(raw)) return false
  const resolved = path.resolve(raw)
  let stat: { isFile: boolean } | null = null
  try {
    stat = await ctx.fs.stat(resolved)
  } catch {
    // A stat failure means we cannot verify the target; treat it as missing.
    return false
  }
  if (!stat?.isFile) return false
  if (opts.trust) {
    ctx.authorizer.authorize(resolved)
  } else if (!ctx.authorizer.isAuthorized(resolved)) {
    return false
  }
  ctx.recents.push(resolved)
  ctx.window.showAndFocus()
  ctx.openFile.send(resolved)
  return true
}
