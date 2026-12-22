import { useEffect, useRef, useState, type ReactNode } from "react"

/** The page in a card's frame: portrait like paper, with the first page's picture over it once there is one. */
export const PAGE_FRAME = "relative block aspect-[3/4] w-full overflow-hidden rounded-md border border-line bg-card transition-colors group-hover:border-line-strong"
export const PAGE_CHOSEN = "border-transparent ring-2 ring-brand ring-offset-2 ring-offset-background"

/**
 * A first page, asked for once its card scrolls into view. The words (`children`) stand in until the picture is
 * there, and stay when there is none; a picture taken before an edit stays until the new one arrives.
 */
export function PagePicture({ load, version, children }: { load?: (() => Promise<string | null>) | undefined; /** Asks again when this changes. */ version: string; children: ReactNode }) {
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [picture, setPicture] = useState<string | null>(null)
  const latest = useRef(load)
  useEffect(() => { latest.current = load })

  useEffect(() => {
    const element = host.current
    if (!element || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() } }, { rootMargin: "200px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let current = true
    latest.current?.().then((taken) => { if (current) setPicture(taken) }, () => undefined)
    return () => { current = false }
  }, [visible, version])

  return (
    <span ref={host} className="block h-full">
      {picture
        ? <img src={picture} alt="" draggable={false} className="size-full object-cover object-top" data-testid="page-picture" />
        : <span className="block h-full overflow-hidden px-3.5 pt-4">{visible ? children : null}</span>}
    </span>
  )
}
