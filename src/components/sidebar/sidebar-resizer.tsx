import { useEffect, useRef, useState, useCallback } from "react"
import { MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"

export interface SidebarResizerProps {
  onWidthChange: (width: number) => void
  side?: "left" | "right"
  className?: string
}

export function SidebarResizer({ onWidthChange, side = "right", className }: SidebarResizerProps) {
  const [isDragging, setIsDragging] = useState(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
    startXRef.current = e.clientX

    // Get current sidebar width from parent element
    const sidebarEl = (e.currentTarget as HTMLElement).parentElement
    if (sidebarEl) {
      startWidthRef.current = sidebarEl.getBoundingClientRect().width
    } else {
      startWidthRef.current = DEFAULT_SIDEBAR_WIDTH
    }
  }, [])

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onWidthChange(DEFAULT_SIDEBAR_WIDTH)
  }, [onWidthChange])

  useEffect(() => {
    if (!isDragging) return

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = (side === "left" ? startXRef.current - e.clientX : e.clientX - startXRef.current)
      const newWidth = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, startWidthRef.current + deltaX))
      onWidthChange(newWidth)
    }

    const handleMouseUp = () => {
      setIsDragging(false)
      document.body.style.removeProperty("cursor")
      document.body.style.removeProperty("user-select")
    }

    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)

    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
      document.body.style.removeProperty("cursor")
      document.body.style.removeProperty("user-select")
    }
  }, [isDragging, onWidthChange, side])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      tabIndex={0}
      onMouseDown={handleMouseDown}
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
