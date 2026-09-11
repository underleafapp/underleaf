import type { CommandContext } from "../command-context.ts"

export function setExportProgress(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  if (typeof args?.active !== "boolean") {
    throw new Error('Missing or invalid "active" argument (expected a boolean)')
  }
  ctx.window.setExportProgress(args.active)
}

export function setAgentBadge(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const count = args?.count
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    throw new Error('Missing or invalid "count" argument (expected a non-negative integer)')
  }
  ctx.window.setAgentBadge(count)
}
