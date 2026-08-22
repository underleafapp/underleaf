import { useEffect, useRef, useState } from "react"

export function useInView<T extends Element>(margin = "200px 0px"): {
  ref: React.RefObject<T | null>
  inView: boolean
} {
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(true)

  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver !== "function") return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting)
      },
      { rootMargin: margin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [margin])

  return { ref, inView }
}
