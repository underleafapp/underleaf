import { ChatCircleTextIcon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Thread } from './document-review'

// Map the quotation across mark boundaries without inserting nodes into Slate.
function quoteRange(block: Element, quote: string) {
  const parts = Array.from(block.querySelectorAll('[data-slate-string]'), (el) => el.firstChild).filter(
    (n): n is Text => n instanceof Text,
  )
  const text = parts.map((n) => n.data).join('')
  const start = text.indexOf(quote)
  if (!quote || start < 0 || start !== text.lastIndexOf(quote)) return
  const end = start + quote.length
  const range = new Range()
  let offset = 0
  for (const part of parts) {
    const next = offset + part.length
    if (offset <= start && start < next) range.setStart(part, start - offset)
    if (offset < end && end <= next) {
      range.setEnd(part, end - offset)
      return range
    }
    offset = next
  }
}

type Pin = { thread: Thread; top: number; wide: boolean }
export function MarginComments({
  threads,
  render,
}: {
  threads: Thread[]
  render: (thread: Thread) => ReactNode
}) {
  const [pins, setPins] = useState<Pin[]>([])
  useEffect(() => {
    const active = threads.filter((t) => !t.resolved && !t.detached)
    if (!active.length) {
      setPins([])
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const next: Pin[] = []
      const ranges: Range[] = []
      for (const thread of active) {
        const block = document.querySelector(
          '[data-slate-editor] [data-block-id="' + CSS.escape(thread.blockId) + '"]',
        )
        if (!block) continue
        const range = quoteRange(block, thread.quote)
        if (range) ranges.push(range)
        const rect = block.getBoundingClientRect()
        const top = (range?.getBoundingClientRect() ?? rect).top
        if (top > 42 && top < innerHeight - 36)
          next.push({ thread, top, wide: innerWidth - rect.right > 258 })
      }
      let bottom = 44
      for (const pin of next.sort((a, b) => a.top - b.top)) {
        pin.top = Math.max(bottom, pin.top)
        bottom = pin.top + (pin.wide ? 72 : 34)
      }
      setPins(next)
      if (typeof Highlight !== 'undefined') CSS.highlights.set('underleaf-comment', new Highlight(...ranges))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new MutationObserver(schedule)
    const root = document.querySelector('[data-slate-editor]')
    if (root) observer.observe(root, { subtree: true, characterData: true, childList: true })
    schedule()
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      CSS.highlights?.delete('underleaf-comment')
    }
  }, [threads])
  return createPortal(
    <>
      {pins.map(({ thread, top, wide }) => (
        <Popover key={thread.threadId}>
          <PopoverTrigger
            aria-label="Read comment"
            title={thread.quote}
            style={{ top }}
            className="surface-floating fixed right-2 z-20 flex items-start gap-2 rounded-lg p-2 text-left text-ui hover:text-brand print:hidden"
          >
            <ChatCircleTextIcon className="size-4 shrink-0" />
            {wide && <span className="line-clamp-2 w-48 wrap-anywhere">{thread.messages[0]?.text}</span>}
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[70vh] w-[min(20rem,92vw)] overflow-auto text-ui wrap-anywhere print:hidden"
          >
            {render(thread)}
          </PopoverContent>
        </Popover>
      ))}
    </>,
    document.body,
  )
}
