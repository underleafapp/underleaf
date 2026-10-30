'use client'

import * as React from 'react'
import type { PlateEditor } from 'platejs/react'
import type { Value } from 'platejs'
import { ArrowClockwiseIcon, CopyIcon, DownloadSimpleIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { loadDocumentV2 } from '@/editor/document/storage'
import { useDocumentStore } from '@/editor/document/store'
import { plateToMarkdown } from '@/editor/export/markdown'
import {
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  toIsoTimestamp,
  type UnderleafDocument,
} from '@/editor/document/schema'
import {
  createDocumentConflict,
  documentConflictCommands,
  resolveDraftConflict,
} from '@/editor/document/repository'
import { copyText } from '@/lib/clipboard'
import { toDocumentContent } from '@/editor/document/document-persistence-utils'

interface DocumentConflictDialogProps {
  editor: PlateEditor
  documentId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onReloadRemote: (document: UnderleafDocument, version: number) => void
  onForkDraftIdChange?: (draftId: string) => void
}

export function DocumentConflictDialog({ editor, documentId, open, onOpenChange, onReloadRemote, onForkDraftIdChange }: DocumentConflictDialogProps) {
  const [loading, setLoading] = React.useState(false)
  const storedConflict = useDocumentStore((state) => state.documentConflict)

  const getConflict = async () => {
    const state = useDocumentStore.getState()
    const local: UnderleafDocument = {
      version: 2,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
      id: documentId,
      title: state.title,
      content: toDocumentContent(editor.children),
      variables: state.variables,
      publishing: state.publishing,
      createdAt: state.createdAt ?? toIsoTimestamp(),
      updatedAt: toIsoTimestamp(),
    }
    if (storedConflict?.documentId === documentId && storedConflict.remoteVersion !== undefined) {
      return createDocumentConflict({
        local,
        localRevision: state.globalRevision,
        expectedVersion: storedConflict.expectedVersion,
        ...(storedConflict.remote ? { remote: storedConflict.remote } : {}),
        remoteVersion: storedConflict.remoteVersion,
        source: 'dialog',
      })
    }
    const remote = await loadDocumentV2(documentId, { retryNotFound: true })
    return createDocumentConflict({
      local,
      localRevision: state.globalRevision,
      expectedVersion: storedConflict?.documentId === documentId ? storedConflict.expectedVersion : state.cloudVersion,
      ...(remote.ok ? { remote: remote.document, remoteVersion: remote.cloudVersion } : {}),
      source: 'dialog',
    })
  }

  const copyLocal = async () => {
    const ok = await copyText(plateToMarkdown(toDocumentContent(editor.children) as unknown as Value))
    if (ok) {
      toast.success('Copied local Markdown to clipboard')
    } else {
      toast.error('Could not copy local content')
    }
  }

  const downloadLocal = () => {
    const blob = new Blob([plateToMarkdown(toDocumentContent(editor.children) as unknown as Value)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'underleaf-local-recovery.md'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const reloadRemote = async () => {
    setLoading(true)
    try {
      const conflict = await getConflict()
      const result = await resolveDraftConflict(conflict, documentConflictCommands.reload())
      if (result.type !== 'reloaded') throw new Error('The remote document could not be loaded.')
      onReloadRemote(result.document, result.version)
      useDocumentStore.getState().setDocumentConflict(null)
      onOpenChange(false)
    } catch (error) {
      toast.error('Could not load the remote document. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const overwriteIfCurrent = async () => {
    setLoading(true)
    try {
      const conflict = await getConflict()
      if (conflict.remoteVersion === undefined) throw new Error('The current remote version could not be established.')
      const result = await resolveDraftConflict(conflict, documentConflictCommands.overwriteIfCurrent(conflict.remoteVersion))
      if (result.type !== 'overwritten') throw new Error('The local document could not be saved.')
      const state = useDocumentStore.getState()
      state.setCloudVersion(result.version)
      state.markSaved(conflict.localRevision)
      const afterSave = useDocumentStore.getState()
      if (afterSave.globalRevision !== afterSave.savedRevision) afterSave.setSaveStatus('idle')
      state.setDocumentConflict(null)
      toast.success('Local changes saved over the remote version')
      onOpenChange(false)
    } catch (error) {
      toast.error('Could not overwrite the remote document. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const forkLocalCopy = async () => {
    setLoading(true)
    try {
      const conflict = await getConflict()
      const result = await resolveDraftConflict(conflict, documentConflictCommands.fork())
      if (result.type !== 'forked') throw new Error('The local copy could not be saved.')
      // The fork has durably captured this exact local revision. Mark the old
      // document clean before navigation so the loader does not retry its
      // known-failed conflict flush and bounce back to the original route.
      const state = useDocumentStore.getState()
      state.markSaved(conflict.localRevision)
      state.setDocumentConflict(null)
      onForkDraftIdChange?.(result.filePath ?? result.document.id)
      toast.success('Saved a local copy of the document')
      onOpenChange(false)
    } catch (error) {
      toast.error('Could not save a local copy. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Document conflict</DialogTitle>
          <DialogDescription>This document changed somewhere else while you were editing. Save a copy of your local work before choosing a version.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="outline" onClick={copyLocal} className="justify-start gap-2"><CopyIcon className="size-4" />Copy local Markdown</Button>
          <Button variant="outline" onClick={downloadLocal} className="justify-start gap-2"><DownloadSimpleIcon className="size-4" />Download local copy</Button>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={forkLocalCopy} disabled={loading}>Save local copy</Button>
          <Button variant="outline" onClick={overwriteIfCurrent} disabled={loading}>Overwrite remote</Button>
          <Button onClick={reloadRemote} disabled={loading} className="gap-2"><ArrowClockwiseIcon className="size-4" />{loading ? 'Loading…' : 'Use remote version'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
