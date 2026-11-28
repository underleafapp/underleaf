/**
 * Underleaf runs on the person's computer: `underleaf open` serves this
 * build from a loopback server and marks its pages with
 * `window.__UNDERLEAF_LOCAL__` (see
 * `packages/runtime-node/src/local-editor/static-files.ts`). The same build
 * also serves the public website (landing page, blog, help), which has no
 * marker.
 */
declare global {
  interface Window {
    __UNDERLEAF_LOCAL__?: {
      apiVersion: number
      /** Present when the person allows anonymous usage analytics (`underleaf telemetry`). */
      telemetry?: { installId: string; version: string }
    }
  }
}

/** Workers started by the local editor carry this name, since they can't see the page's globals. */
export const LOCAL_WORKER_NAME = "underleaf-local"

export function isLocalMode(): boolean {
  if (typeof window !== "undefined") return typeof window.__UNDERLEAF_LOCAL__ === "object" && window.__UNDERLEAF_LOCAL__ !== null
  const scope = globalThis as { name?: unknown }
  return scope.name === LOCAL_WORKER_NAME
}

/** The install id and CLI version to report analytics under, when the CLI allows it. */
export function localTelemetry(): { installId: string; version: string } | undefined {
  if (typeof window === "undefined") return undefined
  const telemetry = window.__UNDERLEAF_LOCAL__?.telemetry
  return telemetry && typeof telemetry.installId === "string" && typeof telemetry.version === "string" ? telemetry : undefined
}

/**
 * Whether the editor on screen is the website's browser editor (`/write`):
 * a draft kept in this browser, with no local server behind it. Set by the
 * editor page while it is open.
 */
let browserEditorActive = false

export function setBrowserEditorActive(active: boolean): void {
  browserEditorActive = active
}

export function isBrowserEditor(): boolean {
  return browserEditorActive
}
