import { ChatCircleTextIcon } from '@underleaf/document-export/product-icons'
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
  rightInset = 0,
  render,
}: {
  threads: Thread[]
  /** Offset from the window's right edge when the right-hand panel is docked. */
  rightInset?: number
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
      const rightEdge = innerWidth - rightInset
      for (const thread of active) {
        const block = document.querySelector(
          '[data-slate-editor] [data-block-id="' + CSS.escape(thread.blockId) + '"]',
        )
        if (!block) continue
        const range = quoteRange(block, thread.quote)
        if (range) ranges.push(range)
        const rect = block.getBoundingClientRect()
        const top = (range?.getBoundingClientRect() ?? rect).top
        if (top > 92 && top < innerHeight - 36) {
          next.push({ thread, top, wide: rightEdge - rect.right > 256 })
        }
      }
      let bottom = 104
      for (const pin of next.sort((a, b) => a.top - b.top)) {
        pin.top = Math.max(bottom, pin.top)
        bottom = pin.top + (pin.wide ? 86 : 38)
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
  }, [threads, rightInset])
  return createPortal(
    <>
      {pins.map(({ thread, top, wide }) => {
        const head = thread.messages[0]
        return (
          <Popover key={thread.threadId}>
            <PopoverTrigger
              aria-label="Read comment"
              title={thread.quote}
              style={{ top, right: rightInset + 12 }}
              className="surface-floating fixed z-20 flex max-w-56 flex-col items-start gap-1 rounded-xl border border-line bg-card/95 p-2.5 text-left text-ui transition-[border-color,box-shadow] hover:border-line-strong hover:text-foreground print:hidden"
            >
              {wide ? (
                <>
                  <div className="flex w-full items-center gap-1.5 text-xs">
                    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-fill-selected text-2xs font-medium text-brand">
                      {(head?.author ?? 'N').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate font-medium text-foreground">{head?.author ?? 'Note'}</span>
                    {thread.messages.length > 1 && (
                      <span className="ml-auto text-2xs text-muted-foreground">{thread.messages.length}</span>
                    )}
                  </div>
                  <span className="line-clamp-2 w-48 text-xs leading-snug text-muted-foreground wrap-anywhere">
                    {head?.text}
                  </span>
                </>
              ) : (
                <ChatCircleTextIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="max-h-[70vh] w-[min(21rem,92vw)] overflow-auto rounded-xl p-3 text-ui wrap-anywhere print:hidden"
            >
              {render(thread)}
            </PopoverContent>
          </Popover>
        )
      })}
    </>,
    document.body,
  )
}
