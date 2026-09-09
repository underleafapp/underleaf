'use client'

import * as React from 'react'
import type { PlateEditor } from 'platejs/react'
import { CheckIcon } from '@phosphor-icons/react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { CONTENT_SCHEMA } from '@/editor/document/schema'

interface CurrentBlockSourceSheetProps {
  editor: PlateEditor
  blockId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Edit one top-level Plate node as native JSON without touching siblings or its stable id. */
export function CurrentBlockSourceSheet({ editor, blockId, open, onOpenChange }: CurrentBlockSourceSheetProps) {
  const [source, setSource] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const original = React.useMemo(() => {
    if (!blockId) return null
    const index = editor.children.findIndex((node) => (node as { id?: unknown }).id === blockId)
    return index >= 0 ? { source: JSON.stringify(editor.children[index], null, 2) } : null
  }, [blockId, editor, open])

  React.useEffect(() => {
    if (!open || !original) return
    setSource(original.source)
    setError(null)
  }, [open, original])

  const apply = () => {
    if (!blockId || !original) return
    try {
      const parsed: unknown = JSON.parse(source)
      const validation = CONTENT_SCHEMA.safeParse([parsed])
      if (!validation.success) throw new Error(validation.error.issues[0]?.message ?? 'Node is not valid Plate JSON.')
      const replacement = validation.data[0]
      if (replacement.id !== blockId) throw new Error('The selected node id must remain unchanged.')

      // Paths can change while this dialog is open (for example, from an AI
      // edit). Resolve the identity again and reject edits to stale content.
      const index = editor.children.findIndex((node) => node.id === blockId)
      if (index < 0) throw new Error('This node was removed. Close the source editor and select another node.')
      if (JSON.stringify(editor.children[index], null, 2) !== original.source) {
        throw new Error('This node changed while you were editing. Reopen the source editor to load its latest content.')
      }
      const nextContent = [...editor.children]
      nextContent[index] = replacement as typeof nextContent[number]
      const documentValidation = CONTENT_SCHEMA.safeParse(nextContent)
      if (!documentValidation.success) {
        throw new Error(documentValidation.error.issues[0]?.message ?? 'The change would make the document invalid.')
      }

      editor.tf.withNewBatch(() => {
        editor.tf.withoutNormalizing(() => {
          editor.tf.removeNodes({ at: [index] })
          editor.tf.insertNodes(replacement as any, { at: [index], select: true })
        })
      })
      onOpenChange(false)
      editor.tf.focus()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not parse the Plate node.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,48rem)] w-[min(48rem,calc(100%-2rem))] max-w-none flex-col gap-0 p-0">
        <DialogHeader className="border-b border-border/70 px-5 py-4">
          <DialogTitle>Plate node source</DialogTitle>
          <DialogDescription>Edit native JSON for the selected node. Its id and sibling nodes are preserved.</DialogDescription>
        </DialogHeader>

        <div className="border-b border-border/70 px-5 py-2 font-mono text-[11px] text-muted-foreground">{blockId ?? 'unknown node'}</div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <Textarea value={source} onChange={(event) => { setSource(event.target.value); setError(null) }} className="h-[min(55vh,30rem)] resize-none bg-background font-mono text-xs leading-relaxed" aria-label="Plate node JSON" spellCheck={false} />
          {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter className="border-t border-border/70 px-5 py-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={apply} disabled={!original} className="gap-1.5"><CheckIcon className="size-4" />Apply node</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
