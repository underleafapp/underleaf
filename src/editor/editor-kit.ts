import { composeEditorKit } from "./editor-feature"
import { INTERACTIVE_EDITOR_FEATURE_REGISTRY } from "./interactive-feature-registry"
import { StructurePlugin } from "./document/structure-plugin"
import { TableSelectionPlugin } from "@/components/ui/table-selection"

/** Interactive editor plugins generated from the ordered feature registry, and the structure notifier numbers wait on. */
export const EditorKit = [...composeEditorKit(INTERACTIVE_EDITOR_FEATURE_REGISTRY, "interactive"), StructurePlugin, TableSelectionPlugin]

export type UnderleafPluginConfig = (typeof EditorKit)[number]
