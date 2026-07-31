const TOUR_COMPLETED_KEY = "underleaf:tour-completed"

export const TOUR_BLOCK_ADDED_EVENT = "underleaf:onboarding:block-added"
export const TOUR_COMPILE_EVENT = "underleaf:onboarding:compiled"
export const TOUR_CHAT_SENT_EVENT = "underleaf:onboarding:chat-sent"

export function isTourCompleted(): boolean {
  try {
    return localStorage.getItem(TOUR_COMPLETED_KEY) === "true"
  } catch {
    return false
  }
}

export function markTourCompleted(): void {
  try {
    localStorage.setItem(TOUR_COMPLETED_KEY, "true")
  } catch {}
}

export function resetTourCompleted(): void {
  try {
    localStorage.removeItem(TOUR_COMPLETED_KEY)
  } catch {}
}
