import { createElement, useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode, type RefObject } from "react"
import { cn } from "@/lib/utils"
import "./landing-motion.css"

/** Scroll motion for the landing page: one shared IntersectionObserver marks
 * elements as seen, and CSS (landing-motion.css) does the rest. Without an
 * observer (tests, old browsers) or with reduced motion, everything shows at
 * once. */

type Listener = (visible: boolean) => void
const listeners = new WeakMap<Element, Listener>()
let observer: IntersectionObserver | null = null

function shared(): IntersectionObserver | null {
  if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return null
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting)
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0 },
  )
  return observer
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

/** True once the element has scrolled into view (or, with `once: false`, while it is in view). */
export function useInView<T extends Element>(ref: RefObject<T | null>, { once = true }: { once?: boolean } = {}): boolean {
  const [visible, setVisible] = useState(() => shared() === null)
  useEffect(() => {
    const element = ref.current
    const io = shared()
    if (!element || !io) {
      setVisible(true)
      return
    }
    listeners.set(element, (isVisible) => {
      if (isVisible) {
        setVisible(true)
        if (once) {
          io.unobserve(element)
          listeners.delete(element)
        }
      } else if (!once) {
        setVisible(false)
      }
    })
    io.observe(element)
    return () => {
      io.unobserve(element)
      listeners.delete(element)
    }
  }, [ref, once])
  return visible
}

/** Fades its children in, rising a few pixels, the first time they scroll into view. One quiet motion per block, never staggered. */
export function Reveal({
  as = "div",
  children,
  className,
  style,
  ...rest
}: {
  as?: ElementType
  children?: ReactNode
  className?: string
  style?: CSSProperties
} & Partial<Record<`data-${string}` | "id" | "aria-label" | "role", string>>) {
  const ref = useRef<HTMLElement>(null)
  const shown = useInView(ref)
  return createElement(
    as,
    {
      ref,
      className: cn("landing-reveal", className),
      "data-shown": shown || undefined,
      style,
      ...rest,
    },
    children,
  )
}

/**
 * Steps through `count` frames every `interval` ms while the element is in
 * view, looping. Reduced motion (or no observer) parks it on the last frame.
 */
export function useLoop<T extends Element>(ref: RefObject<T | null>, count: number, interval: number): number {
  const inView = useInView(ref, { once: false })
  const [frame, setFrame] = useState(0)
  const reduced = prefersReducedMotion()
  useEffect(() => {
    if (!inView || reduced) return
    const id = window.setInterval(() => setFrame((current) => (current + 1) % count), interval)
    return () => window.clearInterval(id)
  }, [inView, reduced, count, interval])
  return reduced || shared() === null ? count - 1 : frame
}

/** True once the visitor has scrolled the page; until then the demo holds its finished frame. */
export function useHasScrolled(): boolean {
  const [scrolled, setScrolled] = useState(() => typeof window !== "undefined" && window.scrollY > 0)
  useEffect(() => {
    if (scrolled) return
    const onScroll = () => {
      if (window.scrollY > 0) setScrolled(true)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [scrolled])
  return scrolled
}
