import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { nanoid } from "nanoid"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Short, URL-friendly ID for drafts (12 chars ≈ 72 bits entropy). */
export function genDraftId() {
  return nanoid(12)
}

export function getUserId() {
  const key = "underleaf_user_id"
  if (typeof window === "undefined") return "server"
  try {
    let id = localStorage.getItem(key)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(key, id)
    }
    return id
  } catch {
    return nanoid(12)
  }
}
