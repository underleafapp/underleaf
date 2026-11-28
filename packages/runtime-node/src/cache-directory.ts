import path from "node:path"
import { homedir } from "node:os"

/** Settings, jobs and local templates: `UNDERLEAF_CONFIG_DIR`, else `~/.config/underleaf`. */
export function defaultConfigDirectory(): string {
  return process.env.UNDERLEAF_CONFIG_DIR ?? path.join(homedir(), ".config", "underleaf")
}

/** The per-user cache: `UNDERLEAF_CACHE_DIR`, else the platform's cache location. */
export function defaultCacheDirectory(): string {
  if (process.env.UNDERLEAF_CACHE_DIR) return process.env.UNDERLEAF_CACHE_DIR
  if (process.platform === "darwin") return path.join(homedir(), "Library", "Caches", "underleaf")
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), "AppData", "Local"), "underleaf", "Cache")
  return path.join(process.env.XDG_CACHE_HOME ?? path.join(homedir(), ".cache"), "underleaf")
}
