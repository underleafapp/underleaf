import type { AnyPluginConfig, Value } from "platejs"
import type { ReferenceNumbering } from "@underleaf/document-core/numbering"

/**
 * Page-aware print features: footnotes, ref/cite text, bibliography, TOC with
 * page numbers, and heading number prefixes. Plugins listed here override the
 * base print kit's components for the same keys.
 */
export const PAGE_FEATURE_PLUGINS: readonly AnyPluginConfig[] = []

/** Rewrites the value before rendering (footnote references → inline footnotes). */
export function preparePrintValue(value: Value, _numbering: ReferenceNumbering): Value {
  return value
}

/** Appended after the print design system. */
export const PAGE_FEATURES_CSS = ""
