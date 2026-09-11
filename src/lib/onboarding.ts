import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { createSessionStoragePort, createStoragePort, type StoragePort } from "@/lib/browser-ports"

const TOUR_COMPLETED_KEY = "underleaf:tour-completed"
const NEW_SIGNUP_PENDING_KEY = "underleaf:new-signup-pending"

export const TOUR_BLOCK_ADDED_EVENT = "underleaf:onboarding:block-added"
export const TOUR_COMPILE_EVENT = "underleaf:onboarding:compiled"
export const TOUR_CHAT_SENT_EVENT = "underleaf:onboarding:chat-sent"

function localPreferences(storage?: StoragePort): StoragePort {
  return storage ?? createStoragePort()
}

function sessionPreferences(storage?: StoragePort): StoragePort {
  return storage ?? createSessionStoragePort()
}

export function isTourCompleted(storage?: StoragePort): boolean {
  try {
    return localPreferences(storage).getItem(TOUR_COMPLETED_KEY) === "true"
  } catch {
    return false
  }
}

export function markTourCompleted(storage?: StoragePort): void {
  try {
    localPreferences(storage).setItem(TOUR_COMPLETED_KEY, "true")
  } catch {}
}

export function resetTourCompleted(storage?: StoragePort): void {
  try {
    localPreferences(storage).removeItem(TOUR_COMPLETED_KEY)
  } catch {}
}

/**
 * Keeps the one-time post-signup offer alive while the OAuth redirect moves
 * through the landing page and into the editor. Session storage prevents the
 * offer from resurfacing in a later browser session.
 */
export function markNewSignupPending(storage?: StoragePort): void {
  try {
    sessionPreferences(storage).setItem(NEW_SIGNUP_PENDING_KEY, "true")
  } catch {}
}

export function hasNewSignupPending(storage?: StoragePort): boolean {
  try {
    return sessionPreferences(storage).getItem(NEW_SIGNUP_PENDING_KEY) === "true"
  } catch {
    return false
  }
}

/** Consumes the pending signup offer exactly once. */
export function consumeNewSignupPending(storage?: StoragePort): boolean {
  if (!hasNewSignupPending(storage)) return false
  try {
    sessionPreferences(storage).removeItem(NEW_SIGNUP_PENDING_KEY)
  } catch {}
  return true
}

/**
 * Pushes the local tour-completion flag to the signed-in user's account
 * (idempotent server-side). No-op for anonymous users — they have no account,
 * so their completion stays in localStorage only.
 */
export function persistTourCompletion(user?: { onboarding_completed_at?: number | null } | null): void {
  if (!user || user.onboarding_completed_at) return
  fetch(getApiUrl("/api/auth/onboarding-complete"), {
    method: "POST",
    credentials: isDesktop() ? "include" : "same-origin",
  }).catch(() => {})
}

/**
 * Reconciles the local tour flag with the signed-in user's server state so
 * onboarding follows the account, not the browser:
 * - signed out → treat this browser as fresh (clears the flag)
 * - server says completed → set the flag (covers sign-in on a new device)
 * - server has no record but the flag is set (completed while anonymous) →
 *   migrate the completion to the account and keep the flag
 */
export function applyUserOnboardingState(user: { onboarding_completed_at?: number | null } | null, storage?: StoragePort): void {
  if (!user) {
    resetTourCompleted(storage)
    return
  }
  if (user.onboarding_completed_at) {
    markTourCompleted(storage)
    return
  }
  if (isTourCompleted(storage)) {
    persistTourCompletion(user)
  }
}
