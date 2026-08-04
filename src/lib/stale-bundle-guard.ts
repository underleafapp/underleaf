const STALE_RELOAD_KEY = "underleaf_stale_reload"

/**
 * Session guard for the stale-bundle auto-reload. Returns true for the first
 * invocation (marking the guard) so the caller should reload; returns false
 * when the guard is already set or storage is unavailable — in the storage
 * case we deliberately skip the reload rather than risk an infinite loop.
 */
export function staleReloadGuard(): boolean {
  try {
    if (!sessionStorage.getItem(STALE_RELOAD_KEY)) {
      sessionStorage.setItem(STALE_RELOAD_KEY, "1")
      return true
    }
  } catch {
    return false
  }
  return false
}