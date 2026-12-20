import { describe, expect, it } from "vitest"
import {
  CALLOUT_ICON_OPTIONS,
  resolveCalloutEmoji,
  resolveCalloutIcon,
  resolveCalloutId,
} from "./callout-icons"
import {
  CheckCircleIcon,
  FlameIcon,
  InfoIcon,
  LightbulbIcon,
  NotePencilIcon,
  PushPinIcon,
  QuestionIcon,
  TargetIcon,
  WarningCircleIcon,
} from "@underleaf/document-export/product-icons"

describe("callout-icons", () => {
  it("provides predefined callout icon options", () => {
    expect(CALLOUT_ICON_OPTIONS.length).toBeGreaterThanOrEqual(8)
    const ids = CALLOUT_ICON_OPTIONS.map((o) => o.id)
    expect(ids).toContain("lightbulb")
    expect(ids).toContain("warning")
    expect(ids).toContain("check")
    expect(ids).toContain("flame")
    expect(ids).toContain("pin")
  })

  describe("resolveCalloutIcon", () => {
    it("resolves direct IDs to Hugeicons icons", () => {
      expect(resolveCalloutIcon("lightbulb")).toBe(LightbulbIcon)
      expect(resolveCalloutIcon("warning")).toBe(WarningCircleIcon)
      expect(resolveCalloutIcon("check")).toBe(CheckCircleIcon)
      expect(resolveCalloutIcon("flame")).toBe(FlameIcon)
      expect(resolveCalloutIcon("pin")).toBe(PushPinIcon)
      expect(resolveCalloutIcon("note")).toBe(NotePencilIcon)
      expect(resolveCalloutIcon("question")).toBe(QuestionIcon)
      expect(resolveCalloutIcon("target")).toBe(TargetIcon)
      expect(resolveCalloutIcon("info")).toBe(InfoIcon)
    })

    it("resolves legacy emojis to their matching Hugeicons icons", () => {
      expect(resolveCalloutIcon("💡")).toBe(LightbulbIcon)
      expect(resolveCalloutIcon("⚠️")).toBe(WarningCircleIcon)
      expect(resolveCalloutIcon("✅")).toBe(CheckCircleIcon)
      expect(resolveCalloutIcon("🔥")).toBe(FlameIcon)
      expect(resolveCalloutIcon("📌")).toBe(PushPinIcon)
      expect(resolveCalloutIcon("📝")).toBe(NotePencilIcon)
      expect(resolveCalloutIcon("❓")).toBe(QuestionIcon)
      expect(resolveCalloutIcon("🎯")).toBe(TargetIcon)
      expect(resolveCalloutIcon("ℹ️")).toBe(InfoIcon)
    })

    it("falls back to LightbulbIcon for unknown or empty values", () => {
      expect(resolveCalloutIcon(undefined)).toBe(LightbulbIcon)
      expect(resolveCalloutIcon("")).toBe(LightbulbIcon)
      expect(resolveCalloutIcon("nonexistent-icon")).toBe(LightbulbIcon)
      expect(resolveCalloutIcon(null)).toBe(LightbulbIcon)
    })
  })

  describe("resolveCalloutEmoji", () => {
    it("maps semantic IDs to fallback emojis", () => {
      expect(resolveCalloutEmoji("lightbulb")).toBe("💡")
      expect(resolveCalloutEmoji("warning")).toBe("⚠️")
      expect(resolveCalloutEmoji("check")).toBe("✅")
      expect(resolveCalloutEmoji("flame")).toBe("🔥")
    })

    it("preserves known legacy emojis", () => {
      expect(resolveCalloutEmoji("💡")).toBe("💡")
      expect(resolveCalloutEmoji("📌")).toBe("📌")
    })

    it("defaults to 💡 for undefined or unknown values", () => {
      expect(resolveCalloutEmoji(undefined)).toBe("💡")
      expect(resolveCalloutEmoji("something-unknown")).toBe("💡")
    })
  })

  describe("resolveCalloutId", () => {
    it("returns direct IDs", () => {
      expect(resolveCalloutId("lightbulb")).toBe("lightbulb")
      expect(resolveCalloutId("warning")).toBe("warning")
    })

    it("normalizes legacy emojis to IDs", () => {
      expect(resolveCalloutId("💡")).toBe("lightbulb")
      expect(resolveCalloutId("⚠️")).toBe("warning")
      expect(resolveCalloutId("✅")).toBe("check")
    })

    it("defaults to lightbulb", () => {
      expect(resolveCalloutId(undefined)).toBe("lightbulb")
      expect(resolveCalloutId("unknown")).toBe("lightbulb")
    })
  })
})
