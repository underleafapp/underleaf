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
const spacingState = new WeakMap<HTMLElement, { node: unknown; signature: string }>()

export function applyWordSpacing(inner: HTMLElement, zoom: number, node: unknown): void {
  const leaves = Array.from(inner.querySelectorAll<HTMLElement>("[data-ul-line]"))
  // The spacing depends on the block, its width and the lines the engine broke: when none changed, the values set last time still hold.
  const signature = `${spacingGeneration}|${inner.offsetWidth}|${zoom}|${leaves.map((leaf) => `${leaf.dataset.ulLine}:${leaf.textContent}`).join("\u0001")}`
  const known = spacingState.get(inner)
  if (known && known.node === node && known.signature === signature) return
  spacingState.set(inner, { node, signature })
  if (leaves.length === 0 || getComputedStyle(inner).textAlign !== "justify") {
    for (const name of Array.from(inner.style)) if (name.startsWith("--ul-ws-")) inner.style.removeProperty(name)
    return
  }
  const lines = new Map<number, HTMLElement[]>()
  for (const leaf of leaves) {
    // A leaf inside another line leaf (marks nest) belongs to the outer one.
    if (leaf.parentElement?.closest("[data-ul-line]") && inner.contains(leaf.parentElement.closest("[data-ul-line]"))) continue
    const line = Number(leaf.dataset.ulLine)
    lines.set(line, [...(lines.get(line) ?? []), leaf])
  }
  const last = Math.max(...lines.keys())
  const box = inner.getBoundingClientRect()
  const style = getComputedStyle(inner)
  const right = box.right - ((Number.parseFloat(style.paddingRight) || 0) + (Number.parseFloat(style.borderRightWidth) || 0)) * zoom
  for (const [line, parts] of lines) {
    if (line === last) continue
    const texts: Text[] = []
    for (const part of parts) {
      const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!(node.parentElement?.closest("[data-slate-zero-width]"))) texts.push(node as Text)
      }
    }
    const text = texts.map((node) => node.data).join("")
    if (text.endsWith("\n")) continue
    const trimmed = text.replace(/\s+$/, "")
    const spaces = trimmed.split(" ").length - 1
    if (spaces === 0 || texts.length === 0) continue
    let remaining = trimmed.length
    let endNode = texts[0]!
    let endOffset = 0
    for (const node of texts) {
      endNode = node
      if (remaining <= node.data.length) { endOffset = remaining; break }
      remaining -= node.data.length
      endOffset = node.data.length
    }
    const range = document.createRange()
    range.setStart(texts[0]!, 0)
    range.setEnd(endNode, endOffset)
    const lineRight = range.getBoundingClientRect().right
    const name = `--ul-ws-${line}`
    const current = Number.parseFloat(inner.style.getPropertyValue(name)) || 0
    const next = current + (right - lineRight) / zoom / spaces
    if (Math.abs(next - current) > 0.05) inner.style.setProperty(name, `${next.toFixed(3)}px`)
  }
}
