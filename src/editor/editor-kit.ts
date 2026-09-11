import { composeEditorKit } from "./editor-feature"
import { INTERACTIVE_EDITOR_FEATURE_REGISTRY } from "./interactive-feature-registry"

/** Interactive editor plugins generated from the ordered feature registry. */
export const EditorKit = composeEditorKit(INTERACTIVE_EDITOR_FEATURE_REGISTRY, "interactive")

export type UnderleafPluginConfig = (typeof EditorKit)[number]
