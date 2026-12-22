import { useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

/**
 * A long title in two lines, cut in the middle: the first line as it starts and the second as it ends, since
 * names that begin alike differ at the end. Null when the whole title fits in two lines.
 */
export function splitTitle(title: string, width: number, measure: (text: string) => number): { tail: string } | null {
  if (width <= 0 || measure(title) <= width) return null
  const words = title.split(/\s+/)
  let lines = 1
  let line = ""
  for (const word of words) {
    const longer = line ? `${line} ${word}` : word
    if (measure(longer) <= width) { line = longer; continue }
    // A word longer than a line breaks inside it.
    lines += line ? 1 : 0
    lines += Math.floor(measure(word) / width)
    line = word
  }
  if (lines <= 2) return null
  let tail = ""
  for (const word of words.toReversed()) {
    const longer = tail ? `${word} ${tail}` : word
    if (measure(longer) > width) break
    tail = longer
  }
  if (!tail) {
    const letters = [...title]
    let from = letters.length - 1
    while (from > 0 && measure(letters.slice(from - 1).join("")) <= width) from -= 1
    tail = letters.slice(from).join("")
  }
  return { tail }
}

let canvas: CanvasRenderingContext2D | null | undefined

function measureIn(font: string): ((text: string) => number) | null {
  canvas ??= document.createElement("canvas").getContext("2d")
  if (!canvas) return null
  canvas.font = font
  return (text) => canvas!.measureText(text).width
}

export function CardTitle({ title, className, onDoubleClick }: { title: string; className?: string; onDoubleClick?: (() => void) | undefined }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [tail, setTail] = useState<string | null>(null)
  useLayoutEffect(() => {
    const element = heading.current
    if (!element) return
    const fit = () => {
      const measure = measureIn(getComputedStyle(element).font)
      setTail(measure ? splitTitle(title, element.clientWidth, measure)?.tail ?? null : null)
    }
    fit()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [title])
  return (
    <h3 ref={heading} title={title} aria-label={title} onDoubleClick={onDoubleClick} className={cn("text-ui font-medium leading-snug", className)}>
      {tail === null ? <span className="line-clamp-2 [overflow-wrap:anywhere]">{title}</span> : (
        <>
          <span className="block truncate">{title}</span>
          <span className="block truncate">{tail}</span>
        </>
      )}
    </h3>
  )
}
