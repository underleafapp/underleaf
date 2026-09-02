import { useEffect, useRef, useState, useCallback } from "react"
import { MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"

export interface SidebarResizerProps {
  onWidthChange: (width: number) => void
  side?: "left" | "right"
  className?: string
}

// Apple Design §9: Soft boundary resistance for overdragging
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

export function SidebarResizer({ onWidthChange, side = "right", className }: SidebarResizerProps) {
  const [isDragging, setIsDragging] = useState(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)
  const currentWidthRef = useRef(0)
  const animFrameRef = useRef<number | null>(null)

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()

    e.currentTarget.setPointerCapture(e.pointerId)
    setIsDragging(true)
    startXRef.current = e.clientX

    const sidebarEl = (e.currentTarget as HTMLElement).parentElement
    const initialWidth = sidebarEl ? sidebarEl.getBoundingClientRect().width : DEFAULT_SIDEBAR_WIDTH
    startWidthRef.current = initialWidth
    currentWidthRef.current = initialWidth

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current)
      animFrameRef.current = null
    }
  }, [])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return
    e.preventDefault()

    const deltaX = (side === "left" ? startXRef.current - e.clientX : e.clientX - startXRef.current)
    const rawWidth = startWidthRef.current + deltaX

    let width = rawWidth
    if (rawWidth < MIN_SIDEBAR_WIDTH) {
      const overshoot = rawWidth - MIN_SIDEBAR_WIDTH
      width = MIN_SIDEBAR_WIDTH + rubberband(overshoot, MIN_SIDEBAR_WIDTH)
    } else if (rawWidth > MAX_SIDEBAR_WIDTH) {
      const overshoot = rawWidth - MAX_SIDEBAR_WIDTH
      width = MAX_SIDEBAR_WIDTH + rubberband(overshoot, MAX_SIDEBAR_WIDTH)
    }

    currentWidthRef.current = width
    onWidthChange(Math.round(width))
  }, [isDragging, onWidthChange, side])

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
    if (!isDragging) return
    setIsDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}

    const current = currentWidthRef.current
    if (current < MIN_SIDEBAR_WIDTH) {
      settleToBoundary(MIN_SIDEBAR_WIDTH)
    } else if (current > MAX_SIDEBAR_WIDTH) {
      settleToBoundary(MAX_SIDEBAR_WIDTH)
    }
  }, [isDragging, settleToBoundary])

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onWidthChange(DEFAULT_SIDEBAR_WIDTH)
  }, [onWidthChange])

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
      aria-label="Resize sidebar"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className={cn(
        "absolute top-0 bottom-0 w-1.5 cursor-col-resize group/resizer z-30 touch-none flex items-center justify-center select-none",
        side === "left" ? "left-0" : "right-0",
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
