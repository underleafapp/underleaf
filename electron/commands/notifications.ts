import type { CommandContext } from "../command-context.ts"

const MAX_NOTIFY_TITLE_LENGTH = 64
const MAX_NOTIFY_BODY_LENGTH = 256

export function notify(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const title = args?.title
  const body = args?.body
  if (typeof title !== "string" || title.trim() === "") {
    throw new Error('Missing or invalid "title" argument')
  }
  if (typeof body !== "string" || body.trim() === "") {
    throw new Error('Missing or invalid "body" argument')
  }
  const trimmedTitle = title.trim().slice(0, MAX_NOTIFY_TITLE_LENGTH)
  const trimmedBody = body.trim().slice(0, MAX_NOTIFY_BODY_LENGTH)
  ctx.notifier.show(trimmedTitle, trimmedBody)
}
