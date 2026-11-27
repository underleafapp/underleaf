import type { AnyPluginConfig, Value } from "platejs"
import { createStaticEditor } from "platejs/static"

export const EDITOR_CODEC_PLUGIN_VERSION = "StaticEditorKit@v2"
export const EDITOR_CODEC_NORMALIZATION_STAGE = "canonical-v2"

export interface EditorCodecContext {
  editor: ReturnType<typeof createStaticEditor>
  pluginVersion: typeof EDITOR_CODEC_PLUGIN_VERSION
  normalizationStage: typeof EDITOR_CODEC_NORMALIZATION_STAGE
}

export function createEditorCodecContext(
  value: Value | undefined,
  plugins: readonly AnyPluginConfig[],
): EditorCodecContext {
  return {
    editor: createStaticEditor({ plugins: [...plugins], ...(value ? { value } : {}) }),
    pluginVersion: EDITOR_CODEC_PLUGIN_VERSION,
    normalizationStage: EDITOR_CODEC_NORMALIZATION_STAGE,
  }
}
