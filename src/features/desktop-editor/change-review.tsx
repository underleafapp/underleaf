import { useState } from 'react'
import { createPortal } from 'react-dom'
import { jumpToBlock } from '@/features/block-jump/block-jump'
import type { Group, Submit } from './document-review'

export function ChangeReview({ group, submit }: { group: Group; submit: Submit }) {
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Several commits may refine the same paragraph. Show its net edit once.
  const byId = new Map<string, Group['changes'][number]>()
  for (const change of group.changes) {
    if (!change.id) continue
    const previous = byId.get(change.id)
    byId.set(change.id, previous ? { ...previous, after: change.after } : change)
  }
  const changes = [...byId.values()]
  const at = Math.min(index, changes.length - 1)
  const current = changes[at]
  if (!current) return null
  const go = (i: number) => {
    const next = (i + changes.length) % changes.length
    setIndex(next)
    setOpen(true)
    jumpToBlock(changes[next].id)
  }
  const decide = async (action: string, all = false) => {
    setBusy(true)
    await submit({ action, reviewId: group.reviewId, ...(all ? {} : { blockId: current.id }) })
    setBusy(false)
  }
  return createPortal(
    <aside
      className="surface-floating fixed bottom-16 right-3 z-30 max-w-[94vw] rounded-lg p-2 text-ui print:hidden"
      aria-label="Review changes"
    >
      {open && (
        <div className="max-h-[42vh] w-80 max-w-full overflow-auto whitespace-pre-wrap p-1 wrap-anywhere">
          <strong>{group.label}</strong>
          {current.before && <del className="block text-muted-foreground">{current.before}</del>}
          {current.after && <ins className="block bg-brand/10 no-underline">{current.after}</ins>}
          <fieldset disabled={busy} className="mt-2 flex flex-wrap justify-between gap-2">
            <button onClick={() => decide('review_undo')}>Reject edit</button>
            <button className="text-brand" onClick={() => decide('review_accept')}>
              Accept edit
            </button>
          </fieldset>
          {(group.truncated || group.settings) && (
            <p className="mt-2">More changes in History. Group actions include them.</p>
          )}
          <fieldset disabled={busy} className="mt-2 flex justify-between border-t pt-2">
            <button onClick={() => decide('review_undo', true)}>Undo group</button>
            <button onClick={() => decide('review_accept', true)}>Accept group</button>
          </fieldset>
        </div>
      )}
      <div className="flex items-center justify-center gap-3">
        <button aria-label="Previous change" onClick={() => go(at - 1)}>
          ←
        </button>
        <button aria-expanded={open} onClick={() => (open ? setOpen(false) : go(at))}>
          {open ? 'Hide' : 'Review'} · {at + 1} / {changes.length}
        </button>
        <button aria-label="Next change" onClick={() => go(at + 1)}>
          →
        </button>
      </div>
    </aside>,
    document.body,
  )
}
