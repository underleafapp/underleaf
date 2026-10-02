import { useCallback, useEffect, useRef, type MutableRefObject } from "react"
import type { Value } from "platejs"
import { toast } from "sonner"

import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { isDesktop } from "@/lib/desktop-env"
import {
  createEmptyContent,
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  toIsoTimestamp,
  type PublishingSettings,
  type UnderleafDocument,
} from "./schema"
import { resetDocumentStore, useDocumentStore } from "./store"
import { DocumentStorageError, loadDocumentV2, saveDocumentV2, saveLocalDocumentV2 } from "./storage"
import { samePersistedDocument, toDocumentContent } from "./document-persistence-utils"
import { getStartingTemplate } from "@/lib/template-registry"
import { templateToPlateValue } from "./template-content"
import { clearDocumentSwitchFlush, flushDocumentBeforeSwitch } from "./document-switch-lifecycle"

export interface DocumentLoaderOptions {
  requestedId?: string
  templateId?: string
  creationRequested: boolean
  onDraftIdChange?: (draftId: string) => void
  initialContentRef: MutableRefObject<Value | null>
}

interface HydratedDocument {
  id: string
  title: string
  content: Value | null
  createdAt: string | null
  filePath?: string | null
  publishing?: UnderleafDocument["publishing"]
  variables?: UnderleafDocument["variables"]
  cloudVersion?: number
}

/** Owns identity, hydration, and first-save document creation. */
export function useDocumentLoader(options: DocumentLoaderOptions): void {
  const {
    requestedId,
    templateId,
    creationRequested,
    onDraftIdChange,
    initialContentRef,
  } = options
  const loadGenerationRef = useRef(0)
  const initialSaveRef = useRef<{ id: string; promise: Promise<{ version: number; filePath?: string }> } | null>(null)
  const creationRef = useRef<{ request?: string; id: string } | null>(null)

  const hydrate = useCallback(async (loaded: HydratedDocument, isCurrent: () => boolean = () => true) => {
    if (!isCurrent()) return
    initialContentRef.current = loaded.content
    const store = useDocumentStore.getState()
    store.setDocumentIdentity(loaded.id, loaded.createdAt)
    store.setFilePath(loaded.filePath ?? null)
    store.setCloudVersion(loaded.cloudVersion)
    store.setTitle(loaded.title)
    if (loaded.publishing !== undefined) store.setPublishing(loaded.publishing)
    if (loaded.variables !== undefined) store.setVariables(loaded.variables)
    store.setErrorReason(null)

    if (loaded.content === null) {
      const template = templateId ? getStartingTemplate(templateId) : null
      const contentNodes = template ? templateToPlateValue(template) : createEmptyContent()
      initialContentRef.current = contentNodes
      const now = toIsoTimestamp()
      const publishing: PublishingSettings = loaded.publishing ?? (template?.pdfDefaults ? {
        margin: template.pdfDefaults.margin as PublishingSettings["margin"],
        paperSize: typeof template.pdfDefaults.paperSize === "string" ? template.pdfDefaults.paperSize : undefined,
        pageNumbers: typeof template.pdfDefaults.pageNumbers === "boolean" ? template.pdfDefaults.pageNumbers : undefined,
        header: typeof template.pdfDefaults.header === "boolean" ? template.pdfDefaults.header : undefined,
        footer: typeof template.pdfDefaults.footer === "boolean" ? template.pdfDefaults.footer : undefined,
        coverPage: template.pdfDefaults.coverPage as Record<string, unknown> | undefined,
      } : {})
      const title = loaded.title && loaded.title !== "Untitled document"
        ? loaded.title
        : (template && template.id !== "blank" && template.id !== "welcome" ? template.name : loaded.title || "Untitled document")
      const document: UnderleafDocument = {
        version: 2,
        schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
        id: loaded.id,
        title,
        content: toDocumentContent(contentNodes),
        variables: loaded.variables ?? [],
        publishing,
        createdAt: now,
        updatedAt: now,
      }
      const currentStore = useDocumentStore.getState()
      currentStore.setDocumentIdentity(loaded.id, now)
      currentStore.setTitle(title)
      currentStore.setPublishing(publishing)
      currentStore.setSaveStatus("saving")
      try {
        const pending = initialSaveRef.current
        const promise = pending?.id === loaded.id ? pending.promise : (isDesktop()
          ? saveLocalDocumentV2(document)
          : saveDocumentV2(document, {
            clientVersion: loaded.cloudVersion,
            getClientVersion: () => useDocumentStore.getState().cloudVersion,
          }))
        initialSaveRef.current = { id: loaded.id, promise }
        const result = await promise
        if (!isCurrent()) return
        if (result.filePath) {
          useDocumentStore.getState().setFilePath(result.filePath)
          onDraftIdChange?.(result.filePath)
        } else {
          onDraftIdChange?.(loaded.id)
        }
        useDocumentStore.getState().setCloudVersion(result.version)
        useDocumentStore.getState().markSaved()
        useDocumentStore.getState().setSaveStatus("saved")
      } catch (error) {
        if (!isCurrent()) return
        if (error instanceof DocumentStorageError && error.status === 409) {
          // Another tab or a dev reload may have won the create. Adopt the
          // remote version when every persisted field is equivalent.
          const remote = await loadDocumentV2(loaded.id, { retryNotFound: true })
          if (isCurrent() && remote.ok && samePersistedDocument(document, remote.document)) {
            initialContentRef.current = remote.document.content as unknown as Value
            useDocumentStore.setState((state) => ({
              ...state,
              id: remote.document.id,
              title: remote.document.title,
              publishing: remote.document.publishing,
              variables: remote.document.variables,
              createdAt: remote.document.createdAt,
              cloudVersion: remote.cloudVersion,
              savedRevision: state.globalRevision,
              saveStatus: "saved",
              errorReason: null,
            }))
            onDraftIdChange?.(remote.document.id)
            // The equivalent remote create is a successful hydration. Returning
            // without publishing the loaded state leaves the keyed editor stuck
            // behind its loading boundary even though the document was adopted.
            useDocumentStore.getState().setIsLoaded(true)
            return
          }
        }
        useDocumentStore.getState().setSaveStatus("error")
        logger.warn(`[document] initial save failed: ${error instanceof Error ? error.message : String(error)}`)
        captureSentryExceptionDeferred(error instanceof Error ? error : new Error(String(error)), { context: "initialDocumentSave" })
      }
    } else {
      onDraftIdChange?.(loaded.filePath ?? loaded.id)
      // Hydration is not an edit. Metadata setters increment the revision, so
      // acknowledge the resulting revision before Plate reports changes.
      useDocumentStore.getState().markSaved()
      useDocumentStore.getState().setSaveStatus("saved")
    }
    if (isCurrent()) useDocumentStore.getState().setIsLoaded(true)
  }, [initialContentRef, onDraftIdChange, templateId])

  useEffect(() => {
    const store = useDocumentStore.getState()
    const controller = new AbortController()
    const generation = ++loadGenerationRef.current
    const isCurrent = () => generation === loadGenerationRef.current && !controller.signal.aborted
    if (store.id && store.id === (requestedId ?? creationRef.current?.id) && initialContentRef.current !== null) {
      if (requestedId) creationRef.current = null
      if (!store.isLoaded && initialSaveRef.current?.id === store.id) {
        void hydrate({ id: store.id, title: store.title, content: null, createdAt: store.createdAt,
          publishing: store.publishing, variables: store.variables }, isCurrent)
        return () => controller.abort()
      }
      store.setIsLoaded(true)
      return
    }

    // A fresh route mount owns a fresh initial-content ref. Even when the
    // global metadata store still names the same draft, keep the editor behind
    // its loading boundary until this owner has hydrated its Plate value.
    // Otherwise a blank fallback editor can mount and overwrite saved content.
    const previousDocumentId = store.id && store.id !== requestedId ? store.id : null
    if (!previousDocumentId) store.setIsLoaded(false)

    void (async () => {
      if (previousDocumentId) {
        // A keyed editor can unmount as part of the same render as this
        // effect. Flush through the old persistence owner before resetting
        // the store, otherwise its scheduled edit has no identity to save.
        const flushed = await flushDocumentBeforeSwitch(previousDocumentId)
        if (!isCurrent()) return
        if (!flushed) {
          // The route may already point at the requested draft by the time a
          // failed save is reported. Restore the old route while preserving
          // the editor and its visible save error for a retry.
          onDraftIdChange?.(previousDocumentId)
          return
        }
        resetDocumentStore()
        clearDocumentSwitchFlush(previousDocumentId)
      }
      useDocumentStore.getState().setIsLoaded(false)

      // Desktop creation uses a temporary UUID until the native file is
      // written. Cloud creation keeps a concrete route id when supplied.
      if (!requestedId || (isDesktop() && creationRequested)) {
        if (!creationRef.current || creationRef.current.request !== requestedId) {
          creationRef.current = { request: requestedId, id: requestedId || crypto.randomUUID() }
        }
        await hydrate({
          id: creationRef.current.id,
          title: "Untitled document",
          content: null,
          createdAt: null,
        }, isCurrent)
        return
      }

      const result = await loadDocumentV2(requestedId, {
        signal: controller.signal,
        retryNotFound: !creationRequested,
      })
      if (!isCurrent()) return
      // A subsequent New route is a distinct create; keep the identity only
      // during effect replay of the current creation request.
      creationRef.current = null
      if (result.ok) {
        await hydrate({
          id: result.document.id,
          title: result.document.title,
          content: result.document.content as unknown as Value,
          createdAt: result.document.createdAt,
          filePath: result.filePath,
          publishing: result.document.publishing,
          variables: result.document.variables,
          cloudVersion: result.cloudVersion,
        }, isCurrent)
        return
      }
      switch (result.reason) {
        case "not-found":
          if (!creationRequested) {
            toast.error("Document not found")
            useDocumentStore.getState().setDocumentIdentity(requestedId, null)
            useDocumentStore.getState().setErrorReason("not-found")
            useDocumentStore.getState().setIsLoaded(true)
            break
          }
          await hydrate({
            id: requestedId || crypto.randomUUID(),
            title: "Untitled document",
            content: null,
            createdAt: null,
          }, isCurrent)
          break
        case "legacy-format":
          useDocumentStore.getState().setErrorReason("legacy-format")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        case "invalid":
          toast.error("This document has an invalid format")
          useDocumentStore.getState().setErrorReason("invalid")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        default:
          toast.error("Failed to load document. Please check your connection and try again.")
          useDocumentStore.getState().setErrorReason("network")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
      }
    })().catch((error) => {
      if (error instanceof DOMException && error.name === "AbortError") return
      if (!isCurrent()) return
      logger.warn(`[document] hydration failed: ${error instanceof Error ? error.message : String(error)}`)
      useDocumentStore.getState().setErrorReason("network")
      useDocumentStore.getState().setFilePath(null)
      useDocumentStore.getState().setIsLoaded(true)
    })

    return () => controller.abort()
  }, [creationRequested, hydrate, initialContentRef, requestedId])
}
