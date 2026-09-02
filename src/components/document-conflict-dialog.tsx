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
import type { UnderleafDocument } from '@/editor/document/schema'
import { copyText } from '@/lib/clipboard'

interface DocumentConflictDialogProps {
  editor: PlateEditor
  documentId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onReloadRemote: (document: UnderleafDocument, version: number) => void
}

export function DocumentConflictDialog({ editor, documentId, open, onOpenChange, onReloadRemote }: DocumentConflictDialogProps) {
  const [loading, setLoading] = React.useState(false)

  const copyLocal = async () => {
    const ok = await copyText(plateToMarkdown(editor.children as Value))
    if (ok) {
      toast.success('Copied local Markdown to clipboard')
    } else {
      toast.error('Could not copy local content')
    }
  }

  const downloadLocal = () => {
    const blob = new Blob([plateToMarkdown(editor.children as Value)], { type: 'text/markdown;charset=utf-8' })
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
      const result = await loadDocumentV2(documentId)
      if (!result.ok) throw new Error('The remote document could not be loaded.')
      onReloadRemote(result.document, result.cloudVersion)
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load the remote document')
    } finally {
      setLoading(false)
    }
  }

  const keepEditingLocally = async () => {
    setLoading(true)
    try {
      const result = await loadDocumentV2(documentId)
      if (result.ok) {
        useDocumentStore.getState().setCloudVersion(result.cloudVersion)
      }
      onOpenChange(false)
    } catch {
      onOpenChange(false)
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
          <Button variant="ghost" onClick={keepEditingLocally} disabled={loading}>Keep editing locally</Button>
          <Button onClick={reloadRemote} disabled={loading} className="gap-2"><ArrowClockwiseIcon className="size-4" />{loading ? 'Loading…' : 'Use remote version'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
