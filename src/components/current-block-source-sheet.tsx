'use client'

import * as React from 'react'
import type { Value } from 'platejs'
import type { PlateEditor } from 'platejs/react'
import { CheckIcon, EyeIcon, PencilSimpleIcon } from '@phosphor-icons/react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { plateToMarkdown, markdownToPlateValue } from '@/editor/export/markdown'
import { cn } from '@/lib/utils'

interface CurrentBlockSourceSheetProps {
  editor: PlateEditor
  blockId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Edit one top-level Plate node without touching siblings or its stable id. */
export function CurrentBlockSourceSheet({ editor, blockId, open, onOpenChange }: CurrentBlockSourceSheetProps) {
  const [mode, setMode] = React.useState<'edit' | 'preview'>('edit')
  const [source, setSource] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const original = React.useMemo(() => {
    if (!blockId) return null
    const index = editor.children.findIndex((node) => (node as { id?: unknown }).id === blockId)
    return index >= 0 ? { index, node: editor.children[index] } : null
  }, [blockId, editor, open])

  React.useEffect(() => {
    if (!open || !original) return
    setSource(plateToMarkdown([original.node] as Value))
    setMode('edit')
    setError(null)
  }, [open, original])

  const apply = () => {
    if (!original) return
    try {
      const parsed = markdownToPlateValue(source)
      if (parsed.length !== 1 || !parsed[0] || typeof parsed[0] !== 'object') {
        throw new Error('Source must deserialize to exactly one block.')
      }
      const replacement = { ...parsed[0], id: blockId }
      editor.tf.withoutNormalizing(() => {
        editor.tf.removeNodes({ at: [original.index] })
        editor.tf.insertNodes(replacement, { at: [original.index], select: true })
      })
      onOpenChange(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not parse this Markdown.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,48rem)] w-[min(48rem,calc(100%-2rem))] max-w-none flex-col gap-0 p-0">
        <DialogHeader className="border-b border-border/70 px-5 py-4">
          <DialogTitle>Block Markdown source</DialogTitle>
          <DialogDescription>Edit only the selected block. Its block ID and all sibling blocks are preserved.</DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between border-b border-border/70 px-5 py-2">
          <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Source mode">
            <button type="button" role="tab" aria-selected={mode === 'edit'} onClick={() => setMode('edit')} className={cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs', mode === 'edit' && 'bg-background text-foreground shadow-sm')}>
              <PencilSimpleIcon className="size-3.5" /> Edit
            </button>
            <button type="button" role="tab" aria-selected={mode === 'preview'} onClick={() => setMode('preview')} className={cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs', mode === 'preview' && 'bg-background text-foreground shadow-sm')}>
              <EyeIcon className="size-3.5" /> Preview
            </button>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">{blockId ?? 'unknown block'}</span>
        </div>

        <div className="min-h-0 flex-1 p-5">
          {mode === 'edit' ? (
            <Textarea value={source} onChange={(event) => { setSource(event.target.value); setError(null) }} className="h-[min(55vh,30rem)] resize-none bg-background font-mono text-xs leading-relaxed" aria-label="Block Markdown source" spellCheck={false} />
          ) : (
            <pre className="h-[min(55vh,30rem)] overflow-auto rounded-lg border border-border/70 bg-muted/30 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{source || 'Nothing to preview.'}</pre>
          )}
          {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter className="border-t border-border/70 px-5 py-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={apply} disabled={!original} className="gap-1.5"><CheckIcon className="size-4" />Apply to block</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
