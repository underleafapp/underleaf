import { SpinnerGapIcon } from "@underleaf/document-export/product-icons"
import { jumpToBlock } from "@/features/block-jump/block-jump"
import type { MeaningState } from "./use-meaning-search"

/** The passages a by-meaning search found; each one jumps to its block. */
export function MeaningResults({ state }: { state: MeaningState }) {
  if (state.status === "idle") return <p className="px-2 pb-1 text-2xs text-muted-foreground">Press Enter to ask your assistant to find passages about this.</p>
  if (state.status === "searching") return <p className="flex items-center gap-1.5 px-2 pb-1 text-2xs text-muted-foreground"><SpinnerGapIcon className="size-3 animate-spin" />Reading the document…</p>
  if (state.status === "failed") return <p className="px-2 pb-1 text-2xs text-destructive" role="alert">{state.message}</p>
  const cut = state.cut ? <p className="px-2 pb-1 text-2xs text-muted-foreground">Only the start of this long document was searched (about its first 300 passages).</p> : null
  if (state.results.length === 0) return <><p className="px-2 pb-1 text-2xs text-muted-foreground">Nothing about “{state.query}”.</p>{cut}</>
  return (
    <>
    {cut}
    <ul aria-label="Passages found" className="flex max-h-64 flex-col overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      {state.results.map((passage) => (
        <li key={passage.n}>
          <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-ui leading-snug text-foreground hover:bg-fill-hover" onClick={() => jumpToBlock(passage.blockId)}>
            <span className="line-clamp-2">{passage.text}</span>
          </button>
        </li>
      ))}
    </ul>
    </>
  )
}
