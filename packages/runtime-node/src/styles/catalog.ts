import path from "node:path"
import { BUILT_IN_STYLES } from "@underleaf/document-core/style"
import { defaultConfigDirectory } from "../cache-directory"
import { LocalStyleStore, viewOf, type SavedStyleView } from "./local-store"

/** The person's style library in the config folder, shared by the editor, the CLI and the MCP server. */
export function localStyleStore(configDirectory = defaultConfigDirectory()): LocalStyleStore {
  return new LocalStyleStore(path.join(configDirectory, "styles"))
}

/** Looks up a saved style by its `user:<id>`, for applying it to a document. */
export function savedStyleResolver(store = localStyleStore()): (id: string) => Promise<SavedStyleView | undefined> {
  return async (id) => {
    if (!id.startsWith("user:")) return undefined
    const style = await store.get(id.slice("user:".length)).catch(() => undefined)
    return style ? viewOf(style) : undefined
  }
}

/** Every style that can be applied: built-ins, then saved ones, with the one new documents use. */
export async function listStyles(store = localStyleStore()) {
  const [saved, settings] = await Promise.all([store.list().catch(() => []), store.settings()])
  const views = await Promise.all(saved.map(viewOf))
  const defaultStyleId = settings.defaultStyleId ?? "builtin:classic"
  return {
    styles: [
      ...BUILT_IN_STYLES.map((style) => ({ id: style.id.slice("builtin:".length), name: style.name, description: style.description, builtIn: true, default: style.id === defaultStyleId })),
      ...views.map((style) => ({ id: style.id, name: style.name, description: style.description, builtIn: false, default: style.id === defaultStyleId })),
    ],
    hint: "Apply one with 'underleaf styles apply --target file:<doc> --style <id>' (MCP: underleaf_document apply_preset). Saved styles are made in the editor's Style tab.",
  }
}
