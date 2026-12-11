import { composeEditorKit } from "./editor-feature"
import { STATIC_EDITOR_FEATURE_REGISTRY } from "./static-feature-registry"

/** Static plugins generated from the same ordered feature registry as EditorKit. */
export const StaticEditorKit = composeEditorKit(STATIC_EDITOR_FEATURE_REGISTRY, "static")
