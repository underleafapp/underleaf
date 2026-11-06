/**
 * Underleaf runs as two products from one build:
 *
 * - **Cloud** (underleaf.xyz): an account, synced documents, collaboration,
 *   the template marketplace and inline AI.
 * - **Local** (`underleaf open`): the same editor served from the CLI on
 *   localhost for one `.underleaf` file. No account, no network, nothing
 *   leaves the machine.
 *
 * The local editor server marks its pages with `window.__UNDERLEAF_LOCAL__`
 * (see `packages/runtime-node/src/local-editor/static-files.ts`).
 */
declare global {
  interface Window {
    __UNDERLEAF_LOCAL__?: { apiVersion: number }
  }
}

/** Workers started by the local editor carry this name, since they can't see the page's globals. */
export const LOCAL_WORKER_NAME = "underleaf-local"

export function isLocalMode(): boolean {
  if (typeof window !== "undefined") return typeof window.__UNDERLEAF_LOCAL__ === "object" && window.__UNDERLEAF_LOCAL__ !== null
  const scope = globalThis as { name?: unknown }
  return scope.name === LOCAL_WORKER_NAME
}

/** Features that need an underleaf.xyz account. They are hidden in the local editor. */
export function hasCloudFeatures(): boolean {
  return !isLocalMode()
}
