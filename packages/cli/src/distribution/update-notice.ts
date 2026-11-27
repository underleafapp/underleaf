import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { defaultCacheDirectory } from "@underleaf/runtime-node/cache-directory"
import { buildInfo, compareVersions, type BuildInfo } from "./build-info"
import { latestVersion, type Fetch } from "./registry"

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const CHECK_TIMEOUT_MS = 1500

export interface UpdateNoticeOptions {
  info?: BuildInfo
  cacheDirectory?: string
  now?: number
  fetch?: Fetch
  env?: NodeJS.ProcessEnv
}

/**
 * At most once a day, ask npm for the latest version (bounded by a short
 * timeout) and return a one-line notice when a newer one exists. Never throws:
 * an offline machine just gets no notice. `UNDERLEAF_NO_UPDATE_CHECK=1` turns it off.
 */
export async function updateNotice(options: UpdateNoticeOptions = {}): Promise<string | undefined> {
  const env = options.env ?? process.env
  const info = options.info ?? buildInfo(env)
  if (info.installMethod === "source" || env.UNDERLEAF_NO_UPDATE_CHECK === "1" || env.CI) return undefined
  const file = path.join(options.cacheDirectory ?? defaultCacheDirectory(), "update-check.json")
  const now = options.now ?? Date.now()
  try {
    let latest: string | null | undefined
    try {
      const cached = JSON.parse(await readFile(file, "utf8")) as { checkedAt?: unknown; latest?: unknown }
      if (typeof cached.checkedAt === "number" && now - cached.checkedAt < CHECK_INTERVAL_MS) latest = typeof cached.latest === "string" ? cached.latest : null
    } catch { /* no usable cache */ }
    if (latest === undefined) {
      // A failed check is remembered too, so an offline machine is not slowed down on every command.
      latest = await latestVersion({ signal: AbortSignal.timeout(CHECK_TIMEOUT_MS), env, ...(options.fetch ? { fetch: options.fetch } : {}) }).catch(() => null)
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, JSON.stringify({ checkedAt: now, latest }))
    }
    if (latest === null || compareVersions(latest, info.version) <= 0) return undefined
    return `Underleaf ${latest} is available (you have ${info.version}). Run 'underleaf update' to install it.`
  } catch {
    return undefined
  }
}
