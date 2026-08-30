import type { Value } from "platejs"

import { exportToDocx, importDocx } from "@platejs/docx-io"
import { createStaticEditor } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"
import { ensureContentIds } from "./markdown"

export interface UnderleafDocxExportOptions {
  title?: string
  orientation?: "portrait" | "landscape"
  fontFamily?: string
  margin?: "compact" | "normal" | "wide"
  variables?: Array<{ key: string; value: string }>
  /** Twips (1 inch = 1440). */
  margins?: { top: number; bottom: number; left?: number; right?: number }
}

function applyVariablesToValue(value: Value, variables?: Array<{ key: string; value: string }>): Value {
  if (!variables || variables.length === 0) return value
  return JSON.parse(
    JSON.stringify(value, (_key, val) => {
      if (typeof val === "string" && val.includes("{{")) {
        return val.replace(/\{\{(\w+)\}\}/g, (match, k) => {
          const found = variables.find((v) => v.key === k)
          return found ? found.value : match
        })
      }
      return val
    })
  )
}

/** Plate value → DOCX blob. HTML serialization runs through
 * StaticEditorKit so kit nodes render their static form before conversion. */
export async function plateToDocxBlob(
  value: Value,
  options: UnderleafDocxExportOptions = {},
): Promise<Blob> {
  let margins = options.margins
  if (!margins && options.margin) {
    const twips = options.margin === "compact" ? 720 : options.margin === "wide" ? 2160 : 1440
    margins = { top: twips, bottom: twips, left: twips, right: twips }
  }

  const transformedValue = applyVariablesToValue(value, options.variables)

  return exportToDocx(transformedValue, {
    title: options.title,
    orientation: options.orientation,
    fontFamily: options.fontFamily,
    ...(margins ? { margins } : {}),
    editorPlugins: StaticEditorKit as never[],
  })
}

/** DOCX → Plate value via mammoth HTML + the kit's HTML deserializer. */
export async function docxToPlateValue(arrayBuffer: ArrayBuffer): Promise<Value> {
  const editor = createStaticEditor({ plugins: StaticEditorKit })
  const result = await importDocx(editor, arrayBuffer)
  // Mammoth/Plate import nodes do not guarantee the V2 identity invariant.
  // Normalize at the DOCX boundary so a direct save cannot be rejected or
  // produce source-map collisions later.
  return ensureContentIds(result.nodes as Value)
}
