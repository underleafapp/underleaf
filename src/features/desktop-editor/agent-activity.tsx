import { useEffect, useRef, useState } from 'react'
import { jumpToBlock } from '@/features/block-jump/block-jump'
import type { Group } from './document-review'

export function useAgentActivity(group?: Group) {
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
  return { follow, setFollow, notice }
}
