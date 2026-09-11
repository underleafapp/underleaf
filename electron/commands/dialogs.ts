import path from "node:path"
import type { CommandContext } from "../command-context.ts"

export async function openFileDialog(ctx: CommandContext): Promise<string | null> {
  if (!ctx.dialogs.hasWindow()) return null
  const picked = await ctx.dialogs.showOpenDialog()
  if (picked === null) return null
  ctx.authorizer.authorize(picked)
  return picked
}

export async function saveFileDialog(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<string | null> {
  const rawName = args?.defaultName
  const baseName = typeof rawName === "string" ? path.basename(rawName.trim()) : ""
  const defaultName = baseName !== "" && baseName !== "." && baseName !== ".."
    ? baseName
    : "Untitled.underleaf"
  if (!ctx.dialogs.hasWindow()) return null
  const picked = await ctx.dialogs.showSaveDialog(
    path.join(ctx.system.getPath("documents"), "Underleaf", defaultName),
  )
  if (picked === null) return null
  ctx.authorizer.authorize(picked)
  return picked
}
