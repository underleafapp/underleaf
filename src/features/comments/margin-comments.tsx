import { ChatCircleTextIcon } from '@underleaf/document-export/product-icons'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Message, type Thread } from './comment-thread'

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

/** A comment's card, or a small button where there is no room for one. */
const CARD_PX = 288
const GAP_PX = 16

type Pin = { thread?: Thread; top: number; left: number; card: boolean }

/**
 * Comments beside the page, each level with the words it is about, and the box a new one is written in. They are
 * placed from what is on screen, so nothing is added to the document.
 */
export function MarginComments({
  threads,
  rightInset = 0,
  draft,
  composer,
  render,
}: {
  threads: Thread[]
  /** Offset from the window's right edge when the right-hand panel is docked. */
  rightInset?: number
  /** The words a new comment is being written about, and its box. */
  draft?: { blockId: string; quote: string }
  composer?: ReactNode
  render: (thread: Thread) => ReactNode
}) {
  const [pins, setPins] = useState<Pin[]>([])
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const active: { blockId: string; quote: string; thread?: Thread }[] = threads
      .filter((t) => !t.resolved && !t.detached)
      .map((thread) => ({ blockId: thread.blockId, quote: thread.quote, thread }))
    if (draft) active.push(draft)
    if (!active.length) {
      setPins([])
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const next: Pin[] = []
      const ranges: Range[] = []
      const rightEdge = innerWidth - rightInset - 12
      for (const { blockId, quote, thread } of active) {
        const block = document.querySelector('[data-slate-editor] [data-block-id="' + CSS.escape(blockId) + '"]')
        if (!block) continue
        const range = quoteRange(block, quote)
        if (range) ranges.push(range)
        const words = range?.getBoundingClientRect() ?? block.getBoundingClientRect()
        // Beside the paper where the window has room, over its margin where it has less.
        const paper = block.closest('.ul-sheet[data-view="pages"]')?.getBoundingClientRect().right
        const text = block.getBoundingClientRect().right
        const left = [paper, text].find((edge) => edge !== undefined && edge + GAP_PX + CARD_PX <= rightEdge)
        const card = left !== undefined || !thread
        if (thread && (words.top < 48 || words.top > innerHeight - 36)) continue
        next.push({
          thread,
          // Where the new comment has to lie over the page, it goes under the words, not on them.
          top: left === undefined && !thread ? words.bottom + 8 : words.top - 8,
          left: left !== undefined ? left + GAP_PX : rightEdge - (card ? CARD_PX : 34),
          card,
        })
      }
      // The new comment stays level with its words; the others make room below it.
      const heights = new Map(Array.from(layer.current?.children ?? [], (el) => [(el as HTMLElement).dataset.pin, (el as HTMLElement).offsetHeight]))
      let bottom = 56
      for (const pin of next.sort((a, b) => a.top - b.top)) {
        pin.top = Math.max(bottom, pin.top)
        bottom = pin.top + (heights.get(pin.thread?.threadId ?? 'draft') ?? (pin.card ? 72 : 34)) + 8
      }
      setPins((now) => same(now, next) ? now : next)
      if (typeof Highlight !== 'undefined') CSS.highlights.set('underleaf-comment', new Highlight(...ranges))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new MutationObserver(schedule)
    const root = document.querySelector('[data-slate-editor]')
    if (root) observer.observe(root, { subtree: true, characterData: true, childList: true })
    const resized = new ResizeObserver(schedule)
    if (root) resized.observe(root)
    if (layer.current) for (const card of layer.current.children) resized.observe(card)
    schedule()
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      observer.disconnect()
      resized.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      CSS.highlights?.delete('underleaf-comment')
    }
  }, [threads, draft, rightInset, pins.length])
  return createPortal(
    <div ref={layer} data-underleaf-ui className="contents print:hidden">
      {pins.map(({ thread, top, left, card }) => {
        const style = { top, left, width: card ? CARD_PX : undefined }
        const frame = 'fixed z-20 rounded-xl border border-line bg-card text-left text-ui shadow-xs print:hidden'
        if (!thread) {
          return (
            <div key="draft" data-pin="draft" role="group" aria-label="New comment" style={style} className={`${frame} z-30 space-y-1.5 p-3`}>
              <p className="font-medium">You</p>
              {composer}
            </div>
          )
        }
        const head = thread.messages[0]
        const more = thread.messages.length - 1
        return (
          <Popover key={thread.threadId}>
            <PopoverTrigger
              data-pin={thread.threadId}
              aria-label={`Comment by ${head?.author || 'Note'}: ${head?.text ?? ''}`}
              title={thread.quote}
              style={style}
              className={`${frame} cursor-default transition-colors hover:border-line-strong ${card ? 'space-y-1 p-3' : 'p-2'}`}
            >
              {card ? (
                <>
                  <Message author={head?.author ?? ''} text={head?.text ?? ''} clamp />
                  {more > 0 && <p className="text-xs text-muted-foreground">{more === 1 ? '1 reply' : `${more} replies`}</p>}
                </>
              ) : (
                <ChatCircleTextIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              style={{ width: CARD_PX }}
              className="max-h-[70vh] overflow-auto rounded-xl p-3 text-ui wrap-anywhere print:hidden"
            >
              {render(thread)}
            </PopoverContent>
          </Popover>
        )
      })}
    </div>,
    document.body,
  )
}

function same(a: Pin[], b: Pin[]): boolean {
  return a.length === b.length && a.every((pin, index) => {
    const other = b[index]!
    return pin.thread === other.thread && pin.top === other.top && pin.left === other.left && pin.card === other.card
  })
}
