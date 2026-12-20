import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { jumpToBlock } from '@/features/block-jump/block-jump'
import type { Group } from './document-review'

export function AgentActivity({ group }: { group?: Group }) {
  const last = useRef<string | null>(null)
  const [follow, setFollow] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!group) return
    const key = group.reviewId + ':' + group.commits
    const previous = last.current
    last.current = key
    if (previous === key || previous === null) return
    setNotice(group.label)
    const ids = new Set(group.latest ?? [])
    const blocks = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slate-editor] [data-block-id]'),
    ).filter((block) => ids.has(block.dataset.blockId!))
    for (const block of blocks) block.classList.add('ul-block-flash')
    if (follow && blocks.length) jumpToBlock(blocks[0].dataset.blockId!)
    const timer = window.setTimeout(() => {
      for (const block of blocks) block.classList.remove('ul-block-flash')
      setNotice('')
    }, 3000)
    return () => {
      clearTimeout(timer)
      for (const block of blocks) block.classList.remove('ul-block-flash')
      setNotice('')
    }
  }, [group, follow])
  useEffect(() => {
    if (!group) last.current = ''
  }, [group])
  if (!group) return null
  return createPortal(
    <div className="surface-floating fixed right-3 top-14 z-30 flex max-w-[85vw] items-center gap-2 rounded-lg px-2 py-1 text-ui print:hidden">
      <span role="status" className="truncate">
        {notice ? 'Agent edited · ' + notice : ''}
      </span>
      <button
        className="shrink-0 rounded-md p-1 aria-pressed:bg-fill-pressed"
        aria-pressed={follow}
        onClick={() => setFollow(!follow)}
      >
        {follow ? 'Following agent' : 'Follow agent'}
      </button>
    </div>,
    document.body,
  )
}
