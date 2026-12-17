/**
 * The app's small settings files (`app-prefs.json`, `window-bounds.json`, `open-documents.json`): read as a
 * plain object whatever is in them (a `null`, an array, garbage or a folder all read as empty), and written
 * whole through a temporary file, so a crash mid-write leaves the old file.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"

export function readJsonObject(file: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readFileSync(file, "utf8"))
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function writeJsonObject(file: string, value: Record<string, unknown>): boolean {
  try {
    mkdirSync(path.dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(value))
    renameSync(temporary, file)
    return true
  } catch {
    return false
  }
}

/** A window rectangle as saved, or undefined when any part of it is not a sane number. */
export function rectangle(value: unknown): { x: number; y: number; width: number; height: number } | undefined {
  if (value === null || typeof value !== "object") return undefined
  const { x, y, width, height } = value as Record<string, unknown>
  const ok = [x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 100_000)
  return ok && (width as number) >= 100 && (height as number) >= 100 ? { x: x as number, y: y as number, width: width as number, height: height as number } : undefined
}

/** Whether enough of a window would show on one of these screens to grab its title bar. */
export function onScreen(bounds: { x: number; y: number; width: number; height: number }, screens: { x: number; y: number; width: number; height: number }[]): boolean {
  return screens.some((area) => {
    const left = Math.max(bounds.x, area.x)
    const right = Math.min(bounds.x + bounds.width, area.x + area.width)
    const top = Math.max(bounds.y, area.y)
    const bottom = Math.min(bounds.y + 40, area.y + area.height)
    return right - left >= 100 && bottom - top >= 20
  })
}
