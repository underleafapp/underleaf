import type { CommandContext } from "../command-context.ts"

export async function startTerminal(ctx: CommandContext): Promise<void> {
  await ctx.pty.start()
}

export function stopTerminal(ctx: CommandContext): void {
  ctx.pty.stop()
}

export function writeTerminal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  if (!ctx.pty.isRunning()) {
    throw new Error("Terminal is not running")
  }
  ctx.pty.write(data)
}

const MAX_TERMINAL_DIMENSION = 1000

export function resizeTerminal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const clamp = (value: unknown): number => {
    const num = Number(value)
    if (!num || !Number.isFinite(num)) return NaN
    return Math.min(MAX_TERMINAL_DIMENSION, Math.max(1, Math.floor(num)))
  }
  const cols = clamp(args?.cols)
  const rows = clamp(args?.rows)
  if (!ctx.pty.isRunning()) {
    throw new Error("Terminal is not running")
  }
  ctx.pty.resize(
    Number.isFinite(cols) ? cols : 80,
    Number.isFinite(rows) ? rows : 24,
  )
}
