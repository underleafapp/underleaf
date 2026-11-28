import type { Value } from "platejs"
import { createStaticEditor } from "platejs/static"
import { StaticEditorKit } from "@/editor/static-editor-kit"

export const EDITOR_CODEC_PLUGIN_VERSION = "StaticEditorKit@v2"
export const EDITOR_CODEC_NORMALIZATION_STAGE = "canonical-v2"

export interface EditorCodecContext {
  editor: ReturnType<typeof createStaticEditor>
  pluginVersion: typeof EDITOR_CODEC_PLUGIN_VERSION
  normalizationStage: typeof EDITOR_CODEC_NORMALIZATION_STAGE
}

/** Create the shared static editor used by Markdown and HTML codecs. */
export function createEditorCodecContext(value?: Value): EditorCodecContext {
  return {
    editor: createStaticEditor({ plugins: StaticEditorKit, ...(value ? { value } : {}) }),
    pluginVersion: EDITOR_CODEC_PLUGIN_VERSION,
    normalizationStage: EDITOR_CODEC_NORMALIZATION_STAGE,
  }
}
