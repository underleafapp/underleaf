import { z } from "zod"
import { mergeBibliographyEntries, parseBibtex } from "./bibtex"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, type BibliographyEntry } from "./references"
import type { DocumentContent } from "./schema"
import type { NativeDocumentState } from "./operations"

/** A non-fatal observation an operation reports alongside its result. */
export interface NativeOperationDiagnostic {
  code: string
  severity: "info" | "warning" | "error"
  message: string
  /** Block the observation is about. */
  path?: string[]
}

export type ImportBibtexOperation = {
  type: "importBibtex"
  bibliographyId: string
  /** True when no bibliography exists yet and one is appended. */
  create: boolean
  /** Entries to add, or replace by key; skipped conflicts are already removed. */
  entries: BibliographyEntry[]
}

export const IMPORT_BIBTEX_ARGUMENT_SCHEMA = z.object({
  bibtex: z.string().min(1).max(4_000_000),
  bibliographyId: z.string().trim().min(1).max(256).optional(),
  onConflict: z.enum(["skip", "replace"]).optional(),
}).strict()

const MAX_DIAGNOSTICS = 500

/** 32-bit FNV-1a: a deterministic, dependency-free fingerprint for stable generated IDs. */
function fingerprint(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

export type GenerateImportResult =
  | { success: true; operation: ImportBibtexOperation; diagnostics: NativeOperationDiagnostic[] }
  | { success: false; error: string }

export function generateImportBibtex(rawArgs: Record<string, unknown>, state: NativeDocumentState): GenerateImportResult {
  const parsedArguments = IMPORT_BIBTEX_ARGUMENT_SCHEMA.safeParse(rawArgs)
  if (!parsedArguments.success) return { success: false, error: parsedArguments.error.issues[0]?.message ?? "Invalid importBibtex operation" }
  const { bibtex, bibliographyId, onConflict = "skip" } = parsedArguments.data

  const existing = bibliographyId
    ? state.content.find((node) => node.id === bibliographyId)
    : state.content.find((node) => node.type === "bibliography")
  if (bibliographyId && (!existing || existing.type !== "bibliography")) return { success: false, error: "The bibliography block was not found" }
  const current = existing ? BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(existing) : undefined
  if (current && !current.success) return { success: false, error: "The existing bibliography is invalid and cannot be merged into" }

  const parsed = parseBibtex(bibtex)
  if (parsed.entries.length === 0) {
    const first = parsed.diagnostics.find((diagnostic) => diagnostic.severity === "error")
    return { success: false, error: `The BibTeX contains no importable entries${first ? `: ${first.message}` : "."}` }
  }

  let id = existing?.id
  if (!id) {
    const used = new Set(state.content.map((node) => node.id))
    const base = `bibliography-${fingerprint(bibtex)}`
    id = base
    for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`
  }
  const path = [id]
  const diagnostics: NativeOperationDiagnostic[] = parsed.diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: `${diagnostic.key ? `${diagnostic.key}: ` : ""}${diagnostic.message}`,
    path,
  }))
  const merge = mergeBibliographyEntries(current?.success ? current.data.entries : [], parsed.entries, onConflict)
  for (const key of merge.replaced) diagnostics.push({ code: "bibtex-key-conflict", severity: "info", message: `${key}: replaced the existing bibliography entry with the imported one.`, path })
  for (const key of merge.skipped) diagnostics.push({ code: "bibtex-key-conflict", severity: "warning", message: `${key}: kept the existing bibliography entry and skipped the imported one. Use onConflict "replace" to overwrite.`, path })
  const entries = parsed.entries.filter((entry) => !merge.skipped.includes(entry.key))
  const capped = diagnostics.length > MAX_DIAGNOSTICS
    ? [...diagnostics.slice(0, MAX_DIAGNOSTICS - 1), { code: "bibtex-diagnostics-truncated", severity: "info" as const, message: `${diagnostics.length - MAX_DIAGNOSTICS + 1} further import diagnostics were omitted.`, path }]
    : diagnostics
  return { success: true, operation: { type: "importBibtex", bibliographyId: id, create: !existing, entries }, diagnostics: capped }
}

export function applyImportBibtex(state: NativeDocumentState, operation: ImportBibtexOperation): NativeDocumentState | null {
  if (operation.create) {
    if (state.content.some((node) => node.id === operation.bibliographyId)) return null
    const node = { id: operation.bibliographyId, type: "bibliography", style: "ieee", entries: operation.entries, children: [{ text: "" }] }
    return { ...state, content: [...state.content, node] as DocumentContent }
  }
  let found = false
  const content = state.content.map((node) => {
    if (node.id !== operation.bibliographyId || node.type !== "bibliography") return node
    found = true
    const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(node)
    if (!parsed.success) return node
    const incoming = new Map(operation.entries.map((entry) => [entry.key, entry]))
    const merged = parsed.data.entries.map((entry) => incoming.get(entry.key) ?? entry)
    const present = new Set(parsed.data.entries.map((entry) => entry.key))
    return { ...node, entries: [...merged, ...operation.entries.filter((entry) => !present.has(entry.key))] }
  })
  return found ? { ...state, content: content as DocumentContent } : null
}
