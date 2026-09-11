import type { Icon } from "@phosphor-icons/react"
import {
  BookmarkSimpleIcon,
  CheckCircleIcon,
  FlameIcon,
  InfoIcon,
  LightbulbIcon,
  LightningIcon,
  NotePencilIcon,
  PushPinIcon,
  QuestionIcon,
  StarIcon,
  TargetIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"

export interface CalloutIconOption {
  id: string
  label: string
  icon: Icon
  emojiFallback: string
}

export const CALLOUT_ICON_OPTIONS: readonly CalloutIconOption[] = [
  { id: "lightbulb", label: "Tip / Idea", icon: LightbulbIcon, emojiFallback: "💡" },
  { id: "info", label: "Information", icon: InfoIcon, emojiFallback: "ℹ️" },
  { id: "warning", label: "Warning / Caution", icon: WarningCircleIcon, emojiFallback: "⚠️" },
  { id: "check", label: "Success / Done", icon: CheckCircleIcon, emojiFallback: "✅" },
  { id: "flame", label: "Urgent / Important", icon: FlameIcon, emojiFallback: "🔥" },
  { id: "question", label: "Question / FAQ", icon: QuestionIcon, emojiFallback: "❓" },
  { id: "note", label: "Note / Reference", icon: NotePencilIcon, emojiFallback: "📝" },
  { id: "pin", label: "Pinned", icon: PushPinIcon, emojiFallback: "📌" },
  { id: "target", label: "Goal / Objective", icon: TargetIcon, emojiFallback: "🎯" },
  { id: "star", label: "Highlight / Favorite", icon: StarIcon, emojiFallback: "⭐" },
  { id: "bookmark", label: "Bookmark", icon: BookmarkSimpleIcon, emojiFallback: "🔖" },
  { id: "lightning", label: "Quick Action", icon: LightningIcon, emojiFallback: "⚡" },
] as const

const ID_TO_OPTION = new Map<string, CalloutIconOption>(
  CALLOUT_ICON_OPTIONS.map((opt) => [opt.id, opt])
)

const EMOJI_TO_ID: Record<string, string> = {
  "💡": "lightbulb",
  "ℹ️": "info",
  "ℹ": "info",
  "⚠️": "warning",
  "✅": "check",
  "✔️": "check",
  "✔": "check",
  "🔥": "flame",
  "❓": "question",
  "❔": "question",
  "📝": "note",
  "✏️": "note",
  "✏": "note",
  "📌": "pin",
  "📍": "pin",
  "🎯": "target",
  "⭐": "star",
  "🌟": "star",
  "🔖": "bookmark",
  "⚡": "lightning",
}

/**
 * Resolves a callout's icon ID or legacy emoji string to the matching Phosphor icon.
 * Falls back to LightbulbIcon if unspecified or unknown.
 */
export function resolveCalloutIcon(idOrEmoji?: unknown): Icon {
  if (typeof idOrEmoji !== "string" || !idOrEmoji.trim()) {
    return LightbulbIcon
  }
  const key = idOrEmoji.trim()
  const direct = ID_TO_OPTION.get(key)
  if (direct) return direct.icon

  const mappedId = EMOJI_TO_ID[key]
  if (mappedId) {
    const opt = ID_TO_OPTION.get(mappedId)
    if (opt) return opt.icon
  }

  return LightbulbIcon
}

/**
 * Resolves a callout's icon to a fallback emoji character for export formats (e.g. Typst, docx).
 */
export function resolveCalloutEmoji(idOrEmoji?: unknown): string {
  if (typeof idOrEmoji !== "string" || !idOrEmoji.trim()) {
    return "💡"
  }
  const key = idOrEmoji.trim()
  const direct = ID_TO_OPTION.get(key)
  if (direct) return direct.emojiFallback

  // If it's already a known emoji, return it
  if (EMOJI_TO_ID[key]) return key

  return "💡"
}

/**
 * Resolves an icon key or legacy emoji to a normalized semantic ID.
 */
export function resolveCalloutId(idOrEmoji?: unknown): string {
  if (typeof idOrEmoji !== "string" || !idOrEmoji.trim()) {
    return "lightbulb"
  }
  const key = idOrEmoji.trim()
  if (ID_TO_OPTION.has(key)) return key
  if (EMOJI_TO_ID[key]) return EMOJI_TO_ID[key]
  return "lightbulb"
}
