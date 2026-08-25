import type { Value } from "platejs"

import { exportToDocx, importDocx } from "@platejs/docx-io"
import { createStaticEditor } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"

export interface UnderleafDocxExportOptions {
  title?: string
  orientation?: "portrait" | "landscape"
  fontFamily?: string
  /** Twips (1 inch = 1440). */
  margins?: { top: number; bottom: number; left?: number; right?: number }
}

/** Plate value → DOCX blob. HTML serialization runs through
 * StaticEditorKit so kit nodes render their static form before conversion. */
export async function plateToDocxBlob(
  value: Value,
  options: UnderleafDocxExportOptions = {},
): Promise<Blob> {
  return exportToDocx(value, {
    title: options.title,
    orientation: options.orientation,
    fontFamily: options.fontFamily,
    ...(options.margins ? { margins: options.margins } : {}),
    editorPlugins: StaticEditorKit as never[],
  })
}

/** DOCX → Plate value via mammoth HTML + the kit's HTML deserializer. */
export async function docxToPlateValue(arrayBuffer: ArrayBuffer): Promise<Value> {
  const editor = createStaticEditor({ plugins: StaticEditorKit })
  const result = await importDocx(editor, arrayBuffer)
  return result.nodes as Value
}
