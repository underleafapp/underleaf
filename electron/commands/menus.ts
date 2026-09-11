import type { CommandContext } from "../command-context.ts"

const MAX_MENU_STATE_KEYS = 64

export function parseMenuState(
  args: Record<string, unknown> | undefined,
): Record<string, boolean> | Error {
  const raw = args?.state
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return new Error('Missing or invalid "state" argument (expected an object of item id → boolean)')
  }
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_MENU_STATE_KEYS) {
    return new Error(`Too many menu state entries (max ${MAX_MENU_STATE_KEYS})`)
  }
  const state: Record<string, boolean> = Object.create(null)
  for (const [id, checked] of entries) {
    if (id === "") return new Error("Menu state contains an empty item id")
    if (typeof checked !== "boolean") {
      return new Error(`Menu item "${id}" must be a boolean`)
    }
    state[id] = checked
  }
  return state
}

export function setMenuState(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): void {
  const state = parseMenuState(args)
  if (state instanceof Error) throw state
  for (const [id, checked] of Object.entries(state)) {
    ctx.menu.setChecked(id, checked)
  }
}
