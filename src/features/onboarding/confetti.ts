/**
 * A small burst of confetti from a point on screen, drawn on a throwaway
 * canvas over the page and removed when the pieces have fallen. Nothing is
 * drawn when the person asks for reduced motion.
 */

const COLORS = ["#ff6b6b", "#ffc94d", "#4fd1a5", "#5aa9ff", "#b388ff", "#ff8fd1"]

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  spin: number
  angle: number
  color: string
  round: boolean
}

export function burstConfetti(origin: { x: number; y: number }, { count = 70, spread = 1 }: { count?: number; spread?: number } = {}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
  const canvas = document.createElement("canvas")
  const context = canvas.getContext?.("2d")
  if (!context) return
  const ratio = window.devicePixelRatio || 1
  canvas.width = window.innerWidth * ratio
  canvas.height = window.innerHeight * ratio
  canvas.setAttribute("aria-hidden", "true")
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "90" })
  document.body.appendChild(canvas)
  context.scale(ratio, ratio)

  const pieces: Piece[] = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9 * spread
    const speed = 6 + Math.random() * 7
    return {
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 5,
      spin: (Math.random() - 0.5) * 0.4,
      angle: Math.random() * Math.PI,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
      round: Math.random() < 0.3,
    }
  })

  const started = performance.now()
  const frame = (now: number) => {
    const age = now - started
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
    context.globalAlpha = Math.max(0, 1 - age / 1800)
    for (const piece of pieces) {
      piece.vy += 0.28
      piece.vx *= 0.985
      piece.x += piece.vx
      piece.y += piece.vy
      piece.angle += piece.spin
      context.save()
      context.translate(piece.x, piece.y)
      context.rotate(piece.angle)
      context.fillStyle = piece.color
      if (piece.round) {
        context.beginPath()
        context.arc(0, 0, piece.size / 2.4, 0, Math.PI * 2)
        context.fill()
      } else {
        context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2)
      }
      context.restore()
    }
    if (age < 1800) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
