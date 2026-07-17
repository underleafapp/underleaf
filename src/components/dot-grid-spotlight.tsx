import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"

interface DotGridSpotlightProps {
  dotColor?: string
  activeDotColor?: string
  spacing?: number
  baseRadius?: number
  activeRadius?: number
  interactionRadius?: number
  activeMaxAlpha?: number
  activeMinAlpha?: number
  ambient?: boolean
  className?: string
}

export function DotGridSpotlight({
  dotColor = "rgba(255, 255, 255, 0.05)",
  activeDotColor = "rgba(255, 255, 255, 0.1)",
  spacing = 10,
  baseRadius = 1,
  activeRadius = 2,
  interactionRadius = 128,
  activeMaxAlpha = 1.0,
  activeMinAlpha = 0.5,
  ambient = false,
  className,
}: DotGridSpotlightProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mouse = useRef({ x: -1000, y: -1000, isActive: false })
  const ambientPos = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let width = 0
    let height = 0
    let animId: number | null = null
    let startTime = performance.now()

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height)

      if (ambient) {
        const elapsed = (time - startTime) / 1000
        const cx = width / 2
        const cy = height / 2
        const rx = Math.max(width * 0.35, 80)
        const ry = Math.max(height * 0.35, 80)
        ambientPos.current = {
          x: cx + rx * Math.sin(elapsed * 0.6),
          y: cy + ry * Math.sin(elapsed * 0.6 * 1.3 + 1.2),
        }
      }

      const spotX = mouse.current.isActive ? mouse.current.x : (ambient ? ambientPos.current.x : -1000)
      const spotY = mouse.current.isActive ? mouse.current.y : (ambient ? ambientPos.current.y : -1000)
      const spotActive = mouse.current.isActive || ambient

      const offsetX = (width % spacing) / 2
      const offsetY = (height % spacing) / 2

      for (let x = offsetX; x <= width; x += spacing) {
        for (let y = offsetY; y <= height; y += spacing) {
          const dx = x - spotX
          const dy = y - spotY
          const distance = Math.sqrt(dx * dx + dy * dy)

          let currentRadius = baseRadius
          let currentColor = dotColor
          let currentAlpha = 1.0

          if (spotActive && distance < interactionRadius) {
            const factor = 1 - distance / interactionRadius
            currentRadius = baseRadius + (activeRadius - baseRadius) * factor
            currentColor = activeDotColor
            currentAlpha = activeMinAlpha + (activeMaxAlpha - activeMinAlpha) * factor
          }

          ctx.globalAlpha = currentAlpha
          ctx.beginPath()
          ctx.arc(x, y, currentRadius, 0, Math.PI * 2)
          ctx.fillStyle = currentColor
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1.0

      animId = requestAnimationFrame(draw)
    }

    const resizeCanvas = () => {
      const parent = canvas.parentElement
      if (!parent) return

      const dpr = window.devicePixelRatio || 1
      width = parent.clientWidth
      height = parent.clientHeight

      if (width === 0 || height === 0) return

      canvas.width = width * dpr
      canvas.height = height * dpr
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.scale(dpr, dpr)

      startTime = performance.now()

      requestAnimationFrame(() => {
        canvas.dataset.ready = "true"
      })
    }

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      mouse.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        isActive: true,
      }
    }

    const handleMouseLeave = () => {
      mouse.current.isActive = false
    }

    if (ambient) {
      canvas.style.cursor = "default"
    }

    canvas.addEventListener("mousemove", handleMouseMove)
    canvas.addEventListener("mouseleave", handleMouseLeave)

    const resizeObserver = new ResizeObserver(() => resizeCanvas())
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement)

    resizeCanvas()
    animId = requestAnimationFrame(draw)

    return () => {
      canvas.removeEventListener("mousemove", handleMouseMove)
      canvas.removeEventListener("mouseleave", handleMouseLeave)
      resizeObserver.disconnect()
      if (animId !== null) cancelAnimationFrame(animId)
    }
  }, [
    spacing,
    baseRadius,
    activeRadius,
    interactionRadius,
    dotColor,
    activeDotColor,
    activeMaxAlpha,
    activeMinAlpha,
    ambient,
  ])

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (rect) {
      mouse.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        isActive: true,
      }
    }
  }

  const handleMouseLeave = () => {
    mouse.current.isActive = false
  }

  return (
    <canvas
      ref={canvasRef}
      data-ready="false"
      className={cn(
        "pointer-events-auto absolute inset-0 block opacity-0 transition-opacity! duration-500 data-[ready=true]:opacity-100",
        className
      )}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    />
  )
}
