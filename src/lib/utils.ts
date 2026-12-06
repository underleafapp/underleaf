import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Teach tailwind-merge the design system's own utilities (src/index.css), or it
// reads `text-ui` as a color and drops it next to `text-muted-foreground`.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["2xs", "ui"] }],
      "font-family": [{ font: ["title"] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Short, URL-friendly ID for drafts (12 chars ≈ 72 bits entropy). */
const ID_ALPHABET = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict"
function shortId(length = 12) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let id = ""
  for (const byte of bytes) id += ID_ALPHABET[byte & 63]
  return id
}

export function genDraftId() {
  return shortId(12)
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
    return shortId(12)
  }
}
