import { useEffect, useRef } from "react"

export function CompilingDots() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let width = 0
    let height = 0
    let animId = 0
    let start = performance.now()
    const spacing = 12
    const baseRadius = 1.5
    let fillR = 128, fillG = 128, fillB = 128

    const readColor = () => {
      const style = getComputedStyle(canvas)
      const m = style.color.match(/\d+/g)
      if (m && m.length >= 3) {
        fillR = +m[0]; fillG = +m[1]; fillB = +m[2]
      }
    }

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height)

      const elapsed = (time - start) / 1000
      const offsetX = (width % spacing) / 2
      const offsetY = (height % spacing) / 2

      for (let x = offsetX; x <= width; x += spacing) {
        for (let y = offsetY; y <= height; y += spacing) {
          const d = Math.sqrt((x - width / 2) ** 2 + (y - height / 2) ** 2)
          const wave = Math.sin(d * 0.04 - elapsed * 2.5) * 0.5 + 0.5
          const radius = baseRadius + wave * 1.2
          const alpha = 0.15 + wave * 0.35

          ctx.fillStyle = `rgb(${fillR}, ${fillG}, ${fillB})`
          ctx.globalAlpha = alpha
          ctx.beginPath()
          ctx.arc(x, y, radius, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1

      animId = requestAnimationFrame(draw)
    }

    const resize = () => {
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
      readColor()
    }

    resize()
    const ro = new ResizeObserver(resize)
    if (canvas.parentElement) ro.observe(canvas.parentElement)

    animId = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(animId)
      ro.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 block text-muted-foreground/60"
    />
  )
}
