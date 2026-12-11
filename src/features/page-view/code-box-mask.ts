import type { BlockSplit } from "./pagination"

/**
 * A mask for the block's drag wrapper that hides the gaps opened inside it, so
 * what is drawn over the whole block (the selection tint) stays on the paper
 * and leaves the space between pages, with its footer and header, alone.
 */
export function gapMask(splits: readonly BlockSplit[], innerTop: number): string {
  const stops: string[] = []
  let shift = 0
  for (const split of splits) {
    const top = innerTop + split.offset + shift
    const bottom = top + split.size
    stops.push(`#000 ${top}px`, `transparent ${top}px`, `transparent ${bottom}px`, `#000 ${bottom}px`)
    shift += split.size
  }
  return `linear-gradient(to bottom, #000 0, ${stops.join(", ")})`
}

/**
 * A code block's box (the pre: fill, border, corners) is one element, so the gap opened inside it
 * would be drawn as one tall box. Hide the gaps in the box itself, so each page holds its own piece
 * of it, as print splits the code block's box.
 */
export function maskCodeBox(inner: HTMLElement, splits: readonly BlockSplit[], zoom: number, precomputedOffset?: number): void {
  const box = inner.querySelector<HTMLElement>("pre")
  if (!box || !inner.querySelector(".slate-code_line")) return
  const offset = precomputedOffset ?? (inner.getBoundingClientRect().top - box.getBoundingClientRect().top) / zoom
  const mask = gapMask(splits, offset)
  box.style.maskImage = mask
  box.style.setProperty("-webkit-mask-image", mask)
}

export function unmaskCodeBox(inner: HTMLElement): void {
  const box = inner.querySelector<HTMLElement>("pre")
  if (!box) return
  box.style.maskImage = ""
  box.style.removeProperty("-webkit-mask-image")
}

