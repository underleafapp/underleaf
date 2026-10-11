import type { WebMCPModelContext } from "./browser-adapter"

type DocumentWithModelContext = Document & { modelContext?: Partial<WebMCPModelContext> }

/** Keep capability detection independent of the optional tool implementation. */
export function getTopLevelModelContext(
  pageDocument: DocumentWithModelContext | undefined = typeof document === "undefined" ? undefined : document,
  pageWindow: Window | undefined = typeof window === "undefined" ? undefined : window,
): WebMCPModelContext | null {
  if (!pageDocument || !pageWindow || pageWindow.top !== pageWindow) return null
  const modelContext = pageDocument.modelContext
  if (typeof modelContext?.registerTool !== "function") return null
  return modelContext as WebMCPModelContext
}
