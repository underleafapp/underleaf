import type { AnyPluginConfig, Value } from "platejs"

import { exportToDocx, importDocx } from "@platejs/docx-io"
import { createStaticEditor } from "platejs/static"

import { isNodeRecord } from "./node-utils"
import { canonicalizeForCodec } from "./document-ir"
import { applyVariablesToValue } from "./variables"
import { ensureContentIds } from "@underleaf/document-core/identity"

export { applyVariablesToValue }

/**
 * DOCX is generated from static HTML. Code preview components rely on Tailwind
 * classes, so use the existing inline-style components for code only.
 */

function isPlateNode(value: unknown): boolean {
  if (!isNodeRecord(value)) return false
  if (typeof value.text === "string") return true
  return Array.isArray(value.children) && value.children.every(isPlateNode)
}

function isPlateValue(value: unknown): value is Value {
  return Array.isArray(value) && value.every(isPlateNode)
}

function normalizeImportedValue(value: unknown): Value {
  const withIds: unknown = ensureContentIds(value)
  if (isPlateValue(withIds)) return withIds
  return [{ type: "p", children: [{ text: "" }] }]
}

function plainText(value: unknown): string {
  if (!isNodeRecord(value)) return ""
  if (typeof value.text === "string") return value.text
  if (!Array.isArray(value.children)) return ""
  return value.children.map(plainText).join("")
}

function flattenFootnotesForDocx(value: Value): Value {
  const definitions: Array<{ identifier: string; text: string }> = []
  const visit = (candidate: unknown): unknown | undefined => {
    if (!isNodeRecord(candidate)) return candidate
    if (candidate.type === "footnoteDefinition") {
      const identifier = typeof candidate.identifier === "string" && candidate.identifier.trim()
        ? candidate.identifier.trim()
        : "?"
      definitions.push({ identifier, text: plainText(candidate) })
      return undefined
    }
    if (candidate.type === "footnoteReference") {
      const identifier = typeof candidate.identifier === "string" && candidate.identifier.trim()
        ? candidate.identifier.trim()
        : "?"
      return { text: `[${identifier}]` }
    }
    if (!Array.isArray(candidate.children)) return candidate
    return { ...candidate, children: candidate.children.map(visit).filter((node) => node !== undefined) }
  }

  const transformed = value.map(visit).filter((node) => node !== undefined)
  for (const definition of definitions) {
    transformed.push({ type: "p", children: [{ text: `[${definition.identifier}] ${definition.text}` }] })
  }
  return transformed as Value
}

export interface UnderleafDocxExportOptions {
  title?: string
  orientation?: "portrait" | "landscape"
  fontFamily?: string
  margin?: "compact" | "normal" | "wide"
  variables?: Array<{ key: string; value: string }>
  /** Twips (1 inch = 1440). */
  margins?: { top: number; bottom: number; left?: number; right?: number }
}

/** Plate value → DOCX blob. HTML serialization runs through
 * StaticEditorKit so kit nodes render their static form before conversion. */
export async function plateToDocxBlob(
  value: Value,
  options: UnderleafDocxExportOptions = {},
  editorPlugins?: readonly AnyPluginConfig[],
): Promise<Blob> {
  let margins = options.margins
  if (!margins && options.margin) {
    const twips = options.margin === "compact" ? 720 : options.margin === "wide" ? 2160 : 1440
    margins = { top: twips, bottom: twips, left: twips, right: twips }
  }

  const transformedValue = canonicalizeForCodec(flattenFootnotesForDocx(applyVariablesToValue(value, options.variables)))

  return exportToDocx(transformedValue, {
    title: options.title,
    orientation: options.orientation,
    fontFamily: options.fontFamily,
    ...(margins ? { margins } : {}),
    editorPlugins: editorPlugins ? [...editorPlugins] : [],
  })
}

/** DOCX → Plate value via mammoth HTML + the kit's HTML deserializer. */
export async function docxToPlateValue(arrayBuffer: ArrayBuffer, editorPlugins?: readonly AnyPluginConfig[]): Promise<Value> {
  const editor = createStaticEditor({ plugins: editorPlugins ? [...editorPlugins] : [] })
  const result = await importDocx(editor, arrayBuffer)
  // Mammoth/Plate import nodes do not guarantee the V2 identity invariant.
  // Normalize at the DOCX boundary so a direct save cannot be rejected or
  // produce source-map collisions later.
  return ensureContentIds(canonicalizeForCodec(normalizeImportedValue(result.nodes)))
}

/** Stable adapter boundary for callers that do not need DOCX implementation details. */
export interface DocxCodec {
  export(value: Value, options?: UnderleafDocxExportOptions): Promise<Blob>
  import(arrayBuffer: ArrayBuffer): Promise<Value>
}

export interface DocxCodecRuntime {
  editorPlugins?: readonly AnyPluginConfig[]
}

export function createDocxCodec(runtime: DocxCodecRuntime = {}): DocxCodec {
  return Object.freeze({
    export: (value: Value, options?: UnderleafDocxExportOptions) => plateToDocxBlob(value, options, runtime.editorPlugins),
    import: (arrayBuffer: ArrayBuffer) => docxToPlateValue(arrayBuffer, runtime.editorPlugins),
  })
}

export const docxCodec = createDocxCodec()
