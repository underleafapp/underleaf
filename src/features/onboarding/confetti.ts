import confetti from "canvas-confetti"

/**
 * A small burst of confetti from a point on screen, drawn on a throwaway
 * canvas over the page and removed when the pieces have fallen. Nothing is
 * drawn when the person asks for reduced motion.
 */

const COLORS = ["#ff6b6b", "#ffc94d", "#4fd1a5", "#5aa9ff", "#b388ff", "#ff8fd1"]

export function burstConfetti(origin: { x: number; y: number }, { count = 70, spread = 1 }: { count?: number; spread?: number } = {}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return
  void confetti({
    particleCount: count,
    spread: Math.min(180, Math.round(80 * spread)),
    origin: {
      x: origin.x / Math.max(1, window.innerWidth),
      y: origin.y / Math.max(1, window.innerHeight),
    },
    colors: COLORS,
    disableForReducedMotion: true,
    zIndex: 90,
  })
}
