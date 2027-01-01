import { useEffect, useRef, useState, type ReactNode } from "react"
import { FileTextIcon } from "@underleaf/document-export/product-icons"

import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { loadLocalPreview, type LocalPreviewBlock } from "./local-home-client"

/** The paper extends past the frame so lifting it on hover never reveals its bottom edge. */
export function CardPreview({ selected, opening, children }: { selected?: boolean | undefined; opening: boolean; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative block h-[124px] overflow-hidden rounded-xl border border-line bg-fill-hover px-3.5 pt-3.5 transition-colors group-hover:border-line-strong", selected && "border-ring bg-fill-selected")}
    >
      <span className="block h-[calc(100%+16px)] overflow-hidden rounded-t-[3px] bg-card px-3.5 pt-3.5 shadow-sm [mask-image:linear-gradient(to_bottom,black_55%,transparent_92%)] motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:-translate-y-1 dark:bg-foreground/[0.14]">
        {children}
      </span>
      {opening ? <span className="absolute inset-0 flex items-center justify-center bg-background/40"><Spinner size="md" aria-hidden /></span> : null}
    </span>
  )
}

function PreviewBlock({ block }: { block: LocalPreviewBlock }) {
  if (block.kind === "divider") return <span className="my-1 block h-px bg-foreground/10" />
  if (block.kind === "media") return <span className="my-1 block h-8 rounded-sm bg-foreground/[0.06]" />
  if (!block.text) return block.kind === "table" ? <span className="my-1 block h-4 border-y border-foreground/10" /> : null
  if (block.kind === "heading") return <span className="line-clamp-1 text-xs font-semibold leading-snug text-foreground/85">{block.text}</span>
  if (block.kind === "code") return <span className="line-clamp-2 whitespace-pre-line rounded-sm bg-foreground/[0.05] px-1 py-0.5 font-mono text-2xs text-foreground/60">{block.text}</span>
  if (block.kind === "table") return <span className="line-clamp-1 border-y border-foreground/10 py-0.5 text-2xs text-foreground/55">{block.text}</span>
  return <span className="line-clamp-3 text-2xs text-foreground/55">{block.text}</span>
}

export function PreviewBlocks({ blocks }: { blocks: LocalPreviewBlock[] | null }) {
  if (!blocks) {
    return (
      <span className="block space-y-1.5">
        <span className="block h-2 w-3/5 rounded-full bg-foreground/10" />
        <span className="block h-1 w-full rounded-full bg-foreground/[0.06]" />
        <span className="block h-1 w-4/5 rounded-full bg-foreground/[0.06]" />
      </span>
    )
  }
  if (!blocks.length) return <span className="flex justify-center pt-4 text-muted-foreground"><FileTextIcon className="size-5" /></span>
  return <span className="block space-y-1">{blocks.map((block, index) => <PreviewBlock key={index} block={block} />)}</span>
}

/** Read the opening blocks once the card is near the viewport, and again when the file changes. */
export function DocumentPreview({ path, modifiedAt }: { path: string; modifiedAt: string }) {
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [blocks, setBlocks] = useState<LocalPreviewBlock[] | null>(null)

  useEffect(() => {
    const element = host.current
    if (!element || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: "120px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let current = true
    loadLocalPreview(path).then((next) => { if (current) setBlocks(next) }, () => { if (current) setBlocks([]) })
    return () => { current = false }
  }, [visible, path, modifiedAt])

  return <span ref={host} className="block"><PreviewBlocks blocks={blocks} /></span>
}
