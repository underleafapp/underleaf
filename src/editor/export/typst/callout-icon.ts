import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { resolveCalloutIcon, resolveCalloutId } from "@/lib/callout-icons"

const iconCache = new Map<string, string>()

/** Render the editor's Phosphor callout icon as a self-contained SVG for Typst. */
export function renderCalloutIconSvg(iconId: unknown, color: string): string {
  const normalizedId = resolveCalloutId(iconId)
  const key = `${normalizedId}:${color}`
  const cached = iconCache.get(key)
  if (cached) return cached

  const Icon = resolveCalloutIcon(normalizedId)
  const svg = renderToStaticMarkup(createElement(Icon, { color, size: 18, weight: "duotone" }))
  iconCache.set(key, svg)
  return svg
}
