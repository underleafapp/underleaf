/** A document as the app reads it from its file. */
export interface EditorDocument {
  id: string
  createdAt: string
  title: string
  content: unknown[]
  publishing: Record<string, unknown>
  variables: Array<{ key: string; value: string }>
}

export interface EditorSaveResult {
  fileDigest: string
  /** The file's content with the editor's changes merged in, when the file had changed meanwhile. */
  merged: EditorDocument | null
  keptEditorBlocks: string[]
  written: boolean
}

export interface BlockPatch {
  index: number
  node: unknown
}

export interface DocumentDeltaRequest {
  reset?: boolean
  order?: string[]
  updated: BlockPatch[]
  title?: string
  publishing?: Record<string, unknown>
  variables?: unknown[]
  /** What this save is, in the version history (a restore); otherwise "Edited in the editor". */
  summary?: string
}

export interface BibtexParseRequest {
  source: string
  existing?: unknown[]
  replaceExisting?: boolean
}

export interface BibtexParseResult {
  entries: unknown[]
  diagnostics: Array<{ code: string; key: string | null; severity: "warning" | "error"; message: string }>
  merged?: { entries: unknown[]; added: string[]; replaced: string[]; skipped: string[] }
}

export interface MarkdownPasteRequest {
  inspect?: boolean
  markdown: string
  existingIds?: string[]
  citationKeys?: string[]
  hasBibliography?: boolean
}

export interface ParsedMarkdown {
  nodes: unknown[];
  bibtexImports: string[];
  frontMatter?: Record<string, unknown>;
}

export interface MarkdownPasteInspection {
  source: string;
  hasExtensions: boolean;
  parsed: ParsedMarkdown | null;
}

/** Wire format shared by Electron and the loopback editor. Each host still
 * authorizes its commands independently, including the document path. */
type Invoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>

export function editorCommands(invoke: Invoke, encode: (bytes: ArrayBuffer) => Uint8Array | string) {
  return {
    editor: {
      open: (path: string) => invoke<{ document: EditorDocument; fileDigest: string }>("editor_open", { path }),
      saveDelta: (path: string, delta: DocumentDeltaRequest, baseDigest: string) =>
        invoke<EditorSaveResult>("editor_save_delta", { path, delta, baseDigest }),
      close: (path: string) => invoke<void>("editor_close", { path }),
      review: (path: string, request: Record<string, unknown>) => invoke("editor_review", { path, request }),
      versions: (path: string, before?: string, limit?: number) => invoke("editor_versions", { path, before, limit }),
      version: (path: string, version: number) => invoke("editor_version", { path, version }),
      checkpoint: (path: string, label: string) => invoke<void>("editor_checkpoint", { path, label }),
      upload: (path: string, key: string, contentType: string, bytes: ArrayBuffer) =>
        invoke<{ url: string; contentType: string; key: string }>("editor_upload", { path, key, contentType, bytes: encode(bytes) }),
    },
    markdown: {
      parsePaste: (request: MarkdownPasteRequest) => invoke<ParsedMarkdown | MarkdownPasteInspection | null>("markdown_parse_paste", { request }),
      serialize: (request: { content: unknown[]; publishing: unknown }) => invoke<string | null>("markdown_export", { request }),
    },
    document: {
      parseBibtex: (request: BibtexParseRequest) => invoke<BibtexParseResult>("document_parse_bibtex", { request }),
      compileDrawingShapes: (request: { shapes: unknown[] }) => invoke<Array<Record<string, unknown>>>("document_compile_drawing_shapes", { request }),
    },
  }
}

export type EditorCommands = ReturnType<typeof editorCommands>
