import type { CommandContext } from "../command-context.ts"

export async function openExternal(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const raw = args?.url
  if (typeof raw !== "string" || raw === "") {
    throw new Error('Missing or invalid "url" argument')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`Invalid URL: ${raw}`)
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Blocked non-http(s) URL: ${raw}`)
  }
  await ctx.system.openExternal(parsed.toString())
}
