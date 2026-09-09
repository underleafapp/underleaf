import { useEffect, useRef, useState, useCallback } from "react"
import { MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"

export interface SidebarResizerProps {
  onWidthChange: (width: number) => void
  side?: "left" | "right"
  className?: string
  minWidth?: number
  maxWidth?: number | (() => number)
  defaultWidth?: number
  ariaLabel?: string
}

// Apple Design §9: Soft boundary resistance for overdragging
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

export function SidebarResizer({
  onWidthChange,
  side = "right",
  className,
  minWidth = MIN_SIDEBAR_WIDTH,
  maxWidth = MAX_SIDEBAR_WIDTH,
  defaultWidth = DEFAULT_SIDEBAR_WIDTH,
  ariaLabel = "Resize sidebar",
}: SidebarResizerProps) {
  const [isDragging, setIsDragging] = useState(false)
  const isDraggingRef = useRef(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)
  const currentWidthRef = useRef(0)
  const animFrameRef = useRef<number | null>(null)

  const getEffectiveMaxWidth = useCallback(() => (
    typeof maxWidth === "function" ? maxWidth() : maxWidth
  ), [maxWidth])

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()

    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {}
    isDraggingRef.current = true
    setIsDragging(true)
    startXRef.current = e.clientX

    const sidebarEl = (e.currentTarget as HTMLElement).parentElement
    const initialWidth = sidebarEl ? sidebarEl.getBoundingClientRect().width : defaultWidth
    startWidthRef.current = initialWidth
    currentWidthRef.current = initialWidth

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current)
      animFrameRef.current = null
    }
  }, [defaultWidth])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    e.preventDefault()

    const deltaX = (side === "left" ? startXRef.current - e.clientX : e.clientX - startXRef.current)
    const rawWidth = startWidthRef.current + deltaX
    const effMaxWidth = getEffectiveMaxWidth()

    let width = rawWidth
    if (rawWidth < minWidth) {
      const overshoot = rawWidth - minWidth
      width = minWidth + rubberband(overshoot, minWidth)
    } else if (rawWidth > effMaxWidth) {
      const overshoot = rawWidth - effMaxWidth
      width = effMaxWidth + rubberband(overshoot, effMaxWidth)
    }

    currentWidthRef.current = width
    onWidthChange(Math.round(width))
  }, [getEffectiveMaxWidth, minWidth, onWidthChange, side])

  const settleToBoundary = useCallback((targetWidth: number) => {
    const startVal = currentWidthRef.current
    const startTime = performance.now()
    const duration = 220 // Snappy critically damped return

    const tick = (now: number) => {
      const elapsed = (now - startTime) / duration
      if (elapsed >= 1) {
        currentWidthRef.current = targetWidth
        onWidthChange(targetWidth)
        animFrameRef.current = null
        return
      }
      // Apple spring easing curve approximation (fast start, smooth deceleration)
      const t = elapsed
      const ease = 1 - Math.pow(1 - t, 3)
      const current = startVal + (targetWidth - startVal) * ease
      currentWidthRef.current = current
      onWidthChange(Math.round(current))
      animFrameRef.current = requestAnimationFrame(tick)
    }
    animFrameRef.current = requestAnimationFrame(tick)
  }, [onWidthChange])

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false
    setIsDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}

    const current = currentWidthRef.current
    const effMaxWidth = getEffectiveMaxWidth()
    if (current < minWidth) {
      settleToBoundary(minWidth)
    } else if (current > effMaxWidth) {
      settleToBoundary(effMaxWidth)
    }
  }, [getEffectiveMaxWidth, minWidth, settleToBoundary])

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onWidthChange(defaultWidth)
  }, [defaultWidth, onWidthChange])

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current)
      }
    }
  }, [])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className={cn(
        "absolute top-0 bottom-0 w-1.5 cursor-col-resize group/resizer z-30 touch-none flex items-center justify-center select-none",
        side === "left" ? "-left-1" : "right-0",
        isDragging && "w-2 bg-primary/20",
        className
      )}
    >
      <div
        className={cn(
          "w-0.5 h-full bg-transparent group-hover/resizer:bg-primary/50 transition-colors duration-150",
          isDragging && "bg-primary"
        )}
      />
    </div>
  )
}
