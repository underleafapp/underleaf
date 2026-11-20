import type { DraftPreviewItem } from "@/lib/draft-preview"

/*
 * A document's first page in miniature: the real headings and paragraphs at
 * thumbnail size, on paper. The sizes here are deliberately below the type
 * scale; this is a picture of a page, not UI text.
 */

function PreviewBlock({ block }: { block: DraftPreviewItem }) {
  if (block.kind === "divider") return <div className="my-1 h-px bg-foreground/10" />
  if (block.kind === "media") return <div className="my-1 h-8 rounded-[2px] bg-foreground/[0.06]" />
  if (!block.text) return null
  if (block.kind === "heading") {
    return <div className="line-clamp-1 font-title text-[9.5px] leading-snug text-foreground/90">{block.text}</div>
  }
  if (block.kind === "code") {
    return <div className="line-clamp-2 whitespace-pre-line rounded-[2px] bg-foreground/[0.05] px-1 py-0.5 font-mono text-[7px] leading-snug text-foreground/60">{block.text}</div>
  }
  if (block.kind === "table") {
    return <div className="line-clamp-1 border-y border-foreground/10 py-0.5 text-[7px] text-foreground/55">{block.text}</div>
  }
  return <p className="line-clamp-3 text-[7.5px] leading-[1.45] text-foreground/55">{block.text}</p>
}

/** The blocks of a miniature page, top to bottom. */
export function PagePreviewBlocks({ items, limit = 14 }: { items: readonly DraftPreviewItem[]; limit?: number }) {
  return <div className="space-y-1">{items.slice(0, limit).map((block, index) => <PreviewBlock key={`${block.label}-${index}`} block={block} />)}</div>
}
