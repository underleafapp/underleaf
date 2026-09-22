import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { desktop } from "@/lib/desktop-bridge"

const PENDING_AUTH_KEY = "underleaf:desktop-oauth-pending"
const AUTH_TTL_MS = 10 * 60_000
const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/

interface PendingDesktopAuth {
  state: string
  verifier: string
  expiresAt: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

let activeBegin: Promise<void> | null = null
const consumedStates: string[] = []

function rememberConsumedState(state: string): void {
  consumedStates.push(state)
  if (consumedStates.length > 4) consumedStates.shift()
}

export interface DesktopAuthCallback {
  code: string
  state: string
}

function base64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
}

function randomBase64Url(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return base64Url(bytes)
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

function readPendingDesktopAuth(): PendingDesktopAuth | null {
  try {
    const raw = sessionStorage.getItem(PENDING_AUTH_KEY)
    if (!raw) return null
    const pending: unknown = JSON.parse(raw)
    if (!isRecord(pending)) {
      clearPendingDesktopAuth()
      return null
    }
    if (
      typeof pending.state !== "string" || !BASE64URL_43.test(pending.state)
      || typeof pending.verifier !== "string" || !BASE64URL_43.test(pending.verifier)
      || typeof pending.expiresAt !== "number" || !Number.isFinite(pending.expiresAt)
      || pending.expiresAt <= Date.now()
    ) {
      sessionStorage.removeItem(PENDING_AUTH_KEY)
      return null
    }
    return { state: pending.state, verifier: pending.verifier, expiresAt: pending.expiresAt }
  } catch {
    clearPendingDesktopAuth()
    return null
  }
}

function clearPendingDesktopAuth(): void {
  try {
    sessionStorage.removeItem(PENDING_AUTH_KEY)
  } catch {
    // Storage failures are handled by the exchange endpoint's single-use code.
  }
}

/** Start the browser-owned OAuth flow without ever exposing the verifier. */
async function beginDesktopAuthRequest(): Promise<void> {
  if (!isDesktop()) {
    window.location.assign(getApiUrl("/api/auth/google"))
    return
  }
  const state = randomBase64Url()
  const verifier = randomBase64Url()
  const challenge = await pkceChallenge(verifier)
  try {
    sessionStorage.setItem(PENDING_AUTH_KEY, JSON.stringify({ state, verifier, expiresAt: Date.now() + AUTH_TTL_MS }))
  } catch {
    throw new Error("Unable to start sign-in because session storage is unavailable")
  }
  const url = new URL(getApiUrl("/api/auth/google"))
  url.searchParams.set("desktop_challenge", challenge)
  url.searchParams.set("desktop_state", state)
  try {
    await desktop.openExternal(url.toString())
  } catch (error) {
    clearPendingDesktopAuth()
    throw error
  }
}

export function beginDesktopAuth(): Promise<void> {
  if (!isDesktop()) return beginDesktopAuthRequest()
  if (activeBegin) return activeBegin
  const request = beginDesktopAuthRequest()
  activeBegin = request
  void request.finally(() => {
    if (activeBegin === request) activeBegin = null
  }).catch(() => {})
  return request
}

/** Exchange a verified deep-link callback for an HttpOnly Electron session. */
export async function completeDesktopAuth(
  callback: unknown,
  refreshUser: () => Promise<unknown>,
): Promise<"complete" | "ignored"> {
  if (!isDesktop() || !callback || typeof callback !== "object") return "ignored"
  if (!isRecord(callback)) return "ignored"
  const code = callback.code
  const state = callback.state
  if (typeof code !== "string" || !BASE64URL_43.test(code) || typeof state !== "string" || !BASE64URL_43.test(state)) {
    return "ignored"
  }
  const pending = readPendingDesktopAuth()
  if (!pending) {
    // A repeated protocol event is harmless. A callback after a cold start
    // cannot recover the verifier from the old renderer session, so make the
    // needed next action clear instead of silently leaving the dialog open.
    if (consumedStates.includes(state)) return "ignored"
    throw new Error("This sign-in link expired. Start sign-in again from the app.")
  }
  if (pending.state !== state) return "ignored"

  // Consume the local one-time request before the network call so duplicate
  // protocol callbacks cannot race two token exchanges.
  clearPendingDesktopAuth()
  rememberConsumedState(state)
  const response = await fetch(getApiUrl("/api/auth/desktop-exchange"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, verifier: pending.verifier }),
  })
  if (!response.ok) throw new Error("Sign-in link expired or could not be verified. Please try again.")
  const user = await refreshUser()
  if (!user) throw new Error("Sign-in was not accepted by the desktop app. Please try again.")
  return "complete"
}
