import { z } from "zod"

import {
  PUBLISHING_SCHEMA,
  VARIABLE_SCHEMA,
} from "@/editor/document/schema"
import { mapDraftMeta } from "@/editor/document/draft-meta"
import { APPLICATION_TOOL_DEFINITIONS } from "./application-definitions"
import { UNDERLEAF_CAPABILITIES } from "./application-capabilities"
import { buildApplicationDocument } from "./application-port"
import { appName, boundedDiagnostics, createFingerprint, errorDetails, safeExportMetadata, withAbort } from "./application-service-utils"
import type {
  ApplicationToolName,
  ApplicationToolPort,
  ApplicationToolResult,
  ApplicationToolService,
  ApplicationToolServiceOptions,
  CreateApplicationDocumentInput,
} from "./application-types"
import { canonicalJson, readLiveDocument, snapshotKey } from "./service-utils"

const DEFAULT_OPTIONS = {
  maxListLimit: 50,
  maxCreateBytes: 2_000_000,
  maxExportBytes: 8 * 1024 * 1024,
  operationTimeoutMs: 120_000,
} as const

const listArgsSchema = z.object({
  query: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  offset: z.number().int().min(0).max(1_000_000).optional(),
  includeTrashed: z.boolean().optional(),
}).strict()

const createArgsSchema = z.object({
  operationId: z.string().min(1).max(128),
  title: z.string().max(500).optional(),
  content: z.unknown().optional(),
  publishing: PUBLISHING_SCHEMA.optional(),
  variables: z.array(VARIABLE_SCHEMA).max(200).optional(),
  open: z.boolean().optional(),
}).strict()

const openArgsSchema = z.object({ documentId: z.string().min(1).max(500) }).strict()
const duplicateArgsSchema = z.object({ documentId: z.string().min(1).max(500), open: z.boolean().optional() }).strict()
const saveArgsSchema = z.object({
  documentId: z.string().min(1).max(500),
  expectedRevision: z.string().min(1).max(1000),
}).strict()
const exportArgsSchema = z.object({
  documentId: z.string().min(1).max(500),
  expectedRevision: z.string().min(1).max(1000),
  format: z.enum(["pdf", "underleaf", "markdown", "html", "typst", "docx"]),
  download: z.boolean().optional(),
}).strict()
const EMPTY_ARGS = z.object({}).strict()

const TOOL_NAMES = new Set<string>(APPLICATION_TOOL_DEFINITIONS.map(({ name }) => name))

interface CreateCacheEntry {
  fingerprint: string
  promise: Promise<{ documentId: string; title: string }>
  documentId?: string
}

interface ActiveCall {
  controller: AbortController
  externalSignal?: AbortSignal
  abortFromCaller?: () => void
}

function fail(
  toolName: ApplicationToolName,
  code: string,
  message: string,
  extra: Partial<ApplicationToolResult> = {},
): ApplicationToolResult {
  return { success: false, toolName, error: { code, message }, ...extra }
}

function succeed(toolName: ApplicationToolName, extra: Partial<ApplicationToolResult> = {}): ApplicationToolResult {
  return { success: true, toolName, ...extra }
}

function validationMessage(error: z.ZodError): string {
  const first = error.issues[0]
  return first ? `${first.path.join(".") || "arguments"}: ${first.message}` : "Arguments are invalid"
}

/** Guarded app-wide document workflows, separate from the current editor's edit tools. */
export function createApplicationToolService(
  port: ApplicationToolPort,
  options: ApplicationToolServiceOptions = {},
): ApplicationToolService {
  const config = {
    maxListLimit: Math.max(1, Math.min(50, options.maxListLimit ?? DEFAULT_OPTIONS.maxListLimit)),
    maxCreateBytes: Math.max(1, options.maxCreateBytes ?? DEFAULT_OPTIONS.maxCreateBytes),
    maxExportBytes: Math.max(1, Math.min(DEFAULT_OPTIONS.maxExportBytes, options.maxExportBytes ?? DEFAULT_OPTIONS.maxExportBytes)),
    operationTimeoutMs: Math.max(1, Math.min(5 * 60_000, options.operationTimeoutMs ?? DEFAULT_OPTIONS.operationTimeoutMs)),
  }
  const activeCalls = new Set<ActiveCall>()
  const createCache = new Map<string, CreateCacheEntry>()
  let disposed = false

  const awaitWork = <T>(promise: Promise<T>, signal: AbortSignal, timeoutCode: string, timeoutMessage: string) => {
    const active = [...activeCalls].find((call) => call.controller.signal === signal)
    return withAbort(promise, signal, config.operationTimeoutMs, timeoutCode, timeoutMessage, () => active?.controller.abort())
  }

  const run = async (
    toolName: ApplicationToolName,
    externalSignal: AbortSignal | undefined,
    action: (signal: AbortSignal) => Promise<ApplicationToolResult>,
  ): Promise<ApplicationToolResult> => {
    if (disposed) return fail(toolName, "SERVICE_DISPOSED", "The application tools are no longer active")
    const controller = new AbortController()
    const active: ActiveCall = { controller }
    if (externalSignal) {
      const abortFromCaller = () => controller.abort()
      active.externalSignal = externalSignal
      active.abortFromCaller = abortFromCaller
      if (externalSignal.aborted) controller.abort()
      else externalSignal.addEventListener("abort", abortFromCaller, { once: true })
    }
    activeCalls.add(active)
    try {
      if (controller.signal.aborted) return fail(toolName, "CANCELLED", "Operation was cancelled")
      return await action(controller.signal)
    } catch (error) {
      const detail = errorDetails(error)
      return fail(toolName, detail.code, detail.message)
    } finally {
      active.externalSignal?.removeEventListener("abort", active.abortFromCaller!)
      activeCalls.delete(active)
    }
  }

  const listDocuments = (args: unknown, signal: AbortSignal) => {
    const parsed = listArgsSchema.safeParse(args ?? {})
    if (!parsed.success) return Promise.resolve(fail("listDocuments", "INVALID_ARGUMENTS", validationMessage(parsed.error)))
    const input = parsed.data
    const limit = Math.min(config.maxListLimit, input.limit ?? 20)
    const offset = input.offset ?? 0
    const query = input.query?.trim().toLocaleLowerCase() ?? ""
    return awaitWork(
      port.listDocuments({ includeTrashed: input.includeTrashed === true }, signal),
      signal,
      "LIST_TIMEOUT",
      "Listing documents exceeded the operation time limit.",
    ).then((rawMetas) => {
      const metas = rawMetas
        .map((meta) => mapDraftMeta(meta))
        .filter((meta): meta is NonNullable<typeof meta> => meta !== null)
        .filter((meta) => input.includeTrashed === true || (!meta.trashed && !meta.isTrashed))
        .filter((meta) => !query || `${meta.title}\n${meta.id}\n${meta.previewText ?? ""}`.toLocaleLowerCase().includes(query))
      const page = metas.slice(offset, offset + limit)
      const documents = page.map((meta) => ({
        id: meta.id,
        title: meta.title,
        updatedAt: meta.updatedAt,
        nodeCount: meta.nodeCount,
        ...(meta.previewText ? { previewText: meta.previewText.slice(0, 180) } : {}),
        ...(meta.starred === undefined ? {} : { starred: meta.starred }),
      }))
      return succeed("listDocuments", {
        documents,
        total: metas.length,
        truncated: offset + documents.length < metas.length,
      })
    })
  }

  const createDocument = async (args: unknown, signal: AbortSignal): Promise<ApplicationToolResult> => {
    const parsed = createArgsSchema.safeParse(args)
    if (!parsed.success) return fail("createDocument", "INVALID_ARGUMENTS", validationMessage(parsed.error))
    const data = parsed.data
    const operationId = data.operationId.trim()
    if (!operationId) return fail("createDocument", "INVALID_ARGUMENTS", "operationId must not be blank")

    const input: CreateApplicationDocumentInput = {
      operationId,
      ...(data.title === undefined ? {} : { title: data.title }),
      ...(data.content === undefined ? {} : { content: data.content }),
      ...(data.publishing === undefined ? {} : { publishing: data.publishing }),
      ...(data.variables === undefined ? {} : { variables: data.variables }),
    }
    let fingerprint: string
    try {
      const serializedInput = canonicalJson(input, { strict: true, maxNodes: 200_000 })
      if (new TextEncoder().encode(serializedInput).byteLength > config.maxCreateBytes) {
        return fail("createDocument", "DOCUMENT_TOO_LARGE", `Create payload exceeds ${config.maxCreateBytes} bytes`)
      }
      fingerprint = createFingerprint(input)
    } catch (error) {
      const detail = errorDetails(error)
      return fail("createDocument", "INVALID_ARGUMENTS", detail.message)
    }

    let entry = createCache.get(operationId)
    if (entry && entry.fingerprint !== fingerprint) {
      return fail("createDocument", "OPERATION_ID_REUSED", "operationId was already used with different document content")
    }
    if (!entry) {
      const promise = Promise.resolve().then(async () => {
        const document = await awaitWork(
          buildApplicationDocument(input),
          signal,
          "CREATE_TIMEOUT",
          "Building the document exceeded the operation time limit.",
        )
        if (entry) entry.documentId = document.id
        const created = await awaitWork(
          port.createDocument(document, operationId, signal),
          signal,
          "CREATE_TIMEOUT_MAY_HAVE_COMPLETED",
          "Creating the document exceeded the operation time limit; verify the document list before retrying.",
        )
        if (typeof created.documentId !== "string" || created.documentId.length === 0 || created.documentId.length > 500) {
          throw new Error("The create adapter did not return a valid document id")
        }
        return { documentId: created.documentId, title: document.title }
      })
      entry = { fingerprint, promise }
      createCache.set(operationId, entry)
      void promise.catch(() => {
        if (createCache.get(operationId) === entry) createCache.delete(operationId)
      })
      while (createCache.size > 500) createCache.delete(createCache.keys().next().value as string)
    }

    let created: { documentId: string; title: string }
    try {
      created = await entry.promise
    } catch (error) {
      const detail = errorDetails(error)
      return fail("createDocument", detail.code, detail.message, entry.documentId ? { documentId: entry.documentId, saveConfirmed: false } : {})
    }
    if (signal.aborted) {
      return fail("createDocument", "CANCELLED_AFTER_CREATE", "The document was created, but the operation was cancelled before opening it", {
        created: true,
        saved: true,
        documentId: created.documentId,
        title: created.title,
      })
    }

    if (data.open === false) {
      return succeed("createDocument", { created: true, saved: true, opened: false, documentId: created.documentId, title: created.title })
    }
    try {
      const opened = await awaitWork(
        port.openDocument(created.documentId, signal),
        signal,
        "OPEN_TIMEOUT",
        "Opening the created document exceeded the operation time limit.",
      )
      const confirmed = opened.success && opened.documentId === created.documentId
      if (!confirmed) {
        return fail("createDocument", "OPEN_FAILED", "The document was created and saved, but the app did not confirm it was opened", {
          created: true,
          saved: true,
          opened: false,
          documentId: created.documentId,
          title: created.title,
        })
      }
      return succeed("createDocument", { created: true, saved: true, opened: true, documentId: created.documentId, title: created.title })
    } catch (error) {
      const detail = errorDetails(error)
      return fail("createDocument", "OPEN_FAILED", detail.message, {
        created: true,
        saved: true,
        opened: false,
        documentId: created.documentId,
        title: created.title,
      })
    }
  }

  const openDocument = async (args: unknown, signal: AbortSignal): Promise<ApplicationToolResult> => {
    const parsed = openArgsSchema.safeParse(args)
    if (!parsed.success) return fail("openDocument", "INVALID_ARGUMENTS", validationMessage(parsed.error))
    const opened = await awaitWork(
      port.openDocument(parsed.data.documentId, signal),
      signal,
      "OPEN_TIMEOUT",
      "Opening the requested document exceeded the operation time limit.",
    )
    if (!opened.success || opened.documentId !== parsed.data.documentId) {
      return fail("openDocument", "OPEN_FAILED", "The app did not confirm that the requested document is loaded", { documentId: parsed.data.documentId, opened: false })
    }
    return succeed("openDocument", { documentId: opened.documentId, opened: true })
  }

  const duplicateDocument = async (args: unknown, signal: AbortSignal): Promise<ApplicationToolResult> => {
    const parsed = duplicateArgsSchema.safeParse(args)
    if (!parsed.success) return fail("duplicateDocument", "INVALID_ARGUMENTS", validationMessage(parsed.error))
    const duplicated = await awaitWork(
      port.duplicateDocument(parsed.data.documentId, signal),
      signal,
      "DUPLICATE_TIMEOUT_MAY_HAVE_COMPLETED",
      "Duplicating the document exceeded the operation time limit; verify the document list before retrying.",
    )
    if (typeof duplicated.documentId !== "string" || duplicated.documentId.length === 0 || duplicated.documentId.length > 500) {
      return fail("duplicateDocument", "DUPLICATE_FAILED", "The duplicate operation did not return a valid document id")
    }
    if (parsed.data.open === false) {
      return succeed("duplicateDocument", { created: true, saved: true, opened: false, documentId: duplicated.documentId })
    }
    try {
      const opened = await awaitWork(
        port.openDocument(duplicated.documentId, signal),
        signal,
        "OPEN_TIMEOUT",
        "Opening the new copy exceeded the operation time limit.",
      )
      if (!opened.success || opened.documentId !== duplicated.documentId) {
        return fail("duplicateDocument", "OPEN_FAILED", "The copy was created, but the app did not confirm it was opened", {
          created: true,
          saved: true,
          opened: false,
          documentId: duplicated.documentId,
        })
      }
      return succeed("duplicateDocument", { created: true, saved: true, opened: true, documentId: duplicated.documentId })
    } catch (error) {
      const detail = errorDetails(error)
      return fail("duplicateDocument", "OPEN_FAILED", detail.message, {
        created: true,
        saved: true,
        opened: false,
        documentId: duplicated.documentId,
      })
    }
  }

  const saveDocument = async (args: unknown, signal: AbortSignal): Promise<ApplicationToolResult> => {
    const parsed = saveArgsSchema.safeParse(args)
    if (!parsed.success) return fail("saveDocument", "INVALID_ARGUMENTS", validationMessage(parsed.error))
    const requested = parsed.data
    const captured = readLiveDocument(() => port.readCurrent())
    if (captured.documentId !== requested.documentId || captured.revision !== requested.expectedRevision) {
      return fail("saveDocument", "STALE_DOCUMENT", "documentId or expectedRevision no longer matches the current document", {
        documentId: captured.documentId,
        revision: captured.revision,
      })
    }
    const saved = await awaitWork(
      port.saveCurrent(requested, signal),
      signal,
      "SAVE_TIMEOUT_MAY_HAVE_COMPLETED",
      "Saving exceeded the operation time limit; read the current document state before retrying.",
    )
    if (!saved.success) return fail("saveDocument", "SAVE_FAILED", "The normal save barrier did not confirm this document", {
      documentId: captured.documentId,
      revision: captured.revision,
      saved: false,
    })
    if (saved.documentId !== captured.documentId || saved.revision !== captured.revision) {
      return fail("saveDocument", "STALE_SAVE", "The save completed for a different document or revision", { saved: false })
    }
    const current = readLiveDocument(() => port.readCurrent())
    if (current.documentId !== captured.documentId || current.revision !== captured.revision || snapshotKey(current.snapshot) !== snapshotKey(captured.snapshot)) {
      return fail("saveDocument", "DOCUMENT_CHANGED_DURING_SAVE", "The document changed while the save barrier was running", {
        documentId: current.documentId,
        revision: current.revision,
        saved: false,
      })
    }
    return succeed("saveDocument", { documentId: current.documentId, revision: current.revision, saved: true })
  }

  const exportDocument = async (args: unknown, signal: AbortSignal): Promise<ApplicationToolResult> => {
    const parsed = exportArgsSchema.safeParse(args)
    if (!parsed.success) return fail("exportDocument", "INVALID_ARGUMENTS", validationMessage(parsed.error))
    const requested = parsed.data
    const download = requested.download === true
    const captured = readLiveDocument(() => port.readCurrent())
    if (captured.documentId !== requested.documentId || captured.revision !== requested.expectedRevision) {
      return fail("exportDocument", "STALE_DOCUMENT", "documentId or expectedRevision no longer matches the current document", {
        documentId: captured.documentId,
        revision: captured.revision,
        format: requested.format,
      })
    }
    const exported = await awaitWork(
      port.exportCurrent({ ...requested, download }, signal),
      signal,
      "EXPORT_TIMEOUT_MAY_HAVE_COMPLETED",
      "Export exceeded the operation time limit; the browser download state cannot be confirmed.",
    )
    if (!exported.success) {
      return fail("exportDocument", "EXPORT_FAILED", "The selected export pipeline did not produce an artifact", {
        documentId: captured.documentId,
        revision: captured.revision,
        format: requested.format,
        diagnostics: boundedDiagnostics(exported.diagnostics),
      })
    }
    if (exported.documentId !== captured.documentId || exported.revision !== captured.revision) {
      return fail("exportDocument", "STALE_EXPORT", "The export adapter returned an artifact for a different document revision", {
        documentId: captured.documentId,
        revision: captured.revision,
        format: requested.format,
        diagnostics: boundedDiagnostics(exported.diagnostics),
      })
    }
    const metadataError = safeExportMetadata(exported, config.maxExportBytes)
    if (metadataError) return fail("exportDocument", "INVALID_EXPORT_RESULT", metadataError, {
      documentId: captured.documentId,
      revision: captured.revision,
      format: requested.format,
    })
    if (download && exported.downloadInitiated !== true) {
      return fail("exportDocument", "DOWNLOAD_NOT_INITIATED", "The export bytes were generated, but the browser download was not initiated", {
        documentId: captured.documentId,
        revision: captured.revision,
        format: requested.format,
        filename: exported.filename,
        mimeType: exported.mimeType,
        byteLength: exported.byteLength,
        bytesBase64: exported.bytesBase64,
      })
    }
    const current = readLiveDocument(() => port.readCurrent())
    if (current.documentId !== captured.documentId || current.revision !== captured.revision || snapshotKey(current.snapshot) !== snapshotKey(captured.snapshot)) {
      return fail("exportDocument", "DOCUMENT_CHANGED_DURING_EXPORT", "The document changed while export was running", {
        documentId: current.documentId,
        revision: current.revision,
        format: requested.format,
      })
    }
    return succeed("exportDocument", {
      documentId: exported.documentId,
      revision: exported.revision,
      format: requested.format,
      filename: exported.filename,
      mimeType: exported.mimeType,
      byteLength: exported.byteLength,
      bytesBase64: exported.bytesBase64,
      downloadInitiated: exported.downloadInitiated === true,
      diagnostics: boundedDiagnostics(exported.diagnostics),
    })
  }

  const execute = async (name: string, args?: unknown, signal?: AbortSignal): Promise<ApplicationToolResult> => {
    if (!TOOL_NAMES.has(name)) return fail("getUnderleafCapabilities", "UNSUPPORTED_TOOL", `Unsupported application tool: ${appName(name)}`)
    const toolName = name as ApplicationToolName
    return run(toolName, signal, async (activeSignal) => {
      switch (toolName) {
        case "listDocuments": return listDocuments(args, activeSignal)
        case "createDocument": return createDocument(args, activeSignal)
        case "openDocument": return openDocument(args, activeSignal)
        case "duplicateDocument": return duplicateDocument(args, activeSignal)
        case "saveDocument": return saveDocument(args, activeSignal)
        case "exportDocument": return exportDocument(args, activeSignal)
        case "getUnderleafCapabilities": {
          const parsed = EMPTY_ARGS.safeParse(args ?? {})
          if (!parsed.success) return fail(toolName, "INVALID_ARGUMENTS", validationMessage(parsed.error))
          return succeed(toolName, { capabilities: UNDERLEAF_CAPABILITIES })
        }
      }
    })
  }

  return {
    execute,
    cancel() {
      for (const active of activeCalls) active.controller.abort()
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const active of activeCalls) active.controller.abort()
      createCache.clear()
    },
  }
}
