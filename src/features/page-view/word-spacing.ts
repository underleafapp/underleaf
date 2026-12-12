/**
 * Justified lines that the engine broke (typst-lines-kit.tsx) end at the
 * right edge as they do in the PDF: each line gets the word spacing that
 * stretches it there. A line before a forced break is not stretched by the
 * browser, so this does what `text-align: justify` would.
 */
/** Bumped whenever the stylesheet, zoom or geometry restarts the page pass: spacing worked out under the old look is stale. */
let spacingGeneration = 0

/** Forget the spacing worked out so far (the stylesheet, zoom or geometry changed). */
export function resetWordSpacing(): void {
  spacingGeneration += 1
}

const spacingState = new WeakMap<HTMLElement, { node: unknown; signature: string; hadProperties: boolean }>()

export interface WordSpacingWrite {
  inner: HTMLElement
  node: unknown
  signature: string
  clearOnly: boolean
  updates?: Array<[string, string]>
}

/**
 * Pure DOM read phase: computes `--ul-ws-N` updates without writing styles,
 * so callers can batch all reads before committing style mutations.
 */
export function collectWordSpacing(inner: HTMLElement, zoom: number, node: unknown): WordSpacingWrite | null {
  const leafNodes = inner.querySelectorAll<HTMLElement>("[data-ul-line]")
  if (leafNodes.length === 0) {
    const known = spacingState.get(inner)
    if (!known?.hadProperties) {
      spacingState.set(inner, { node, signature: `${spacingGeneration}||${zoom}`, hadProperties: false })
      return null
    }
    return { inner, node, signature: `${spacingGeneration}||${zoom}`, clearOnly: true }
  }

  const leaves = Array.from(leafNodes)
  const signature = `${spacingGeneration}|${inner.offsetWidth}|${zoom}|${leaves.map((leaf) => `${leaf.dataset.ulLine}:${leaf.textContent}`).join("\u0001")}`
  const known = spacingState.get(inner)
  if (known && known.node === node && known.signature === signature) return null

  const style = getComputedStyle(inner)
  if (style.textAlign !== "justify") {
    return { inner, node, signature, clearOnly: true }
  }

  const lines = new Map<number, HTMLElement[]>()
  for (const leaf of leaves) {
    // A leaf inside another line leaf (marks nest) belongs to the outer one.
    const parentLine = leaf.parentElement?.closest("[data-ul-line]")
    if (parentLine && inner.contains(parentLine)) continue
    const line = Number(leaf.dataset.ulLine)
    lines.set(line, [...(lines.get(line) ?? []), leaf])
  }
  if (lines.size < 2) {
    return { inner, node, signature, clearOnly: true }
  }
  const last = Math.max(...lines.keys())
  const box = inner.getBoundingClientRect()
  const right = box.right - ((Number.parseFloat(style.paddingRight) || 0) + (Number.parseFloat(style.borderRightWidth) || 0)) * zoom

  // The engine may close spaces up a little. A line that would need more holds something wider here
  // than in print: it keeps normal spaces (and wraps) instead of running its words together.
  const tightest = -(Number.parseFloat(style.fontSize) || 16) * 0.12
  const updates: Array<[string, string]> = []
  const range = document.createRange()
  for (const [line, parts] of lines) {
    if (line === last) continue
    const texts: Text[] = []
    for (const part of parts) {
      const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (!(t.parentElement?.closest("[data-slate-zero-width]"))) texts.push(t as Text)
      }
    }
    const text = texts.map((t) => t.data).join("")
    if (text.endsWith("\n")) continue
    const trimmed = text.replace(/\s+$/, "")
    const spaces = trimmed.split(" ").length - 1
    if (spaces === 0 || texts.length === 0) continue
    let remaining = trimmed.length
    let endNode = texts[0]!
    let endOffset = 0
    for (const t of texts) {
      endNode = t
      if (remaining <= t.data.length) { endOffset = remaining; break }
      remaining -= t.data.length
      endOffset = t.data.length
    }
    range.setStart(texts[0]!, 0)
    range.setEnd(endNode, endOffset)
    const lineRight = range.getBoundingClientRect().right
    const name = `--ul-ws-${line}`
    const current = Number.parseFloat(inner.style.getPropertyValue(name)) || 0
    const wanted = current + (right - lineRight) / zoom / spaces
    const next = wanted < tightest ? 0 : wanted
    if (Math.abs(next - current) > 0.05) {
      updates.push([name, `${next.toFixed(3)}px`])
    }
  }

  return { inner, node, signature, clearOnly: false, updates }
}

/** Pure DOM write phase for a prepared word-spacing record. */
export function commitWordSpacing(write: WordSpacingWrite): void {
  const { inner, node, signature, clearOnly, updates } = write
  if (clearOnly) {
    for (const name of Array.from(inner.style)) {
      if (name.startsWith("--ul-ws-")) inner.style.removeProperty(name)
    }
    spacingState.set(inner, { node, signature, hadProperties: false })
    return
  }
  let hasAny = spacingState.get(inner)?.hadProperties ?? false
  if (updates) {
    for (const [name, value] of updates) {
      inner.style.setProperty(name, value)
      hasAny = true
    }
  }
  spacingState.set(inner, { node, signature, hadProperties: hasAny })
}

export function applyWordSpacing(inner: HTMLElement, zoom: number, node: unknown): void {
  const write = collectWordSpacing(inner, zoom, node)
  if (write) commitWordSpacing(write)
}
