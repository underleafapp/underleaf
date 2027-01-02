import { useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { GithubLogoIcon } from "@underleaf/document-export/product-icons"
import { GITHUB_URL } from "@/components/landing/github-link"
import { cn } from "@/lib/utils"

const LINKS = [
  { label: "Features", href: "#features" },
  { label: "Blocks", href: "#blocks" },
  { label: "Questions", href: "#questions" },
]

/** Hysteresis prevents flickering when trackpad momentum bounces near the top. */
const COMPACT_AFTER = 80
const EXPAND_BELOW = 24

/** True once the page has scrolled past the top. One passive listener, read once per frame. */
function useScrolled(compactAfter: number, expandBelow: number): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      const y = Math.max(0, window.scrollY)
      setScrolled((prev) => (y > compactAfter ? true : y < expandBelow ? false : prev))
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(read)
    }
    read()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [compactAfter, expandBelow])
  return scrolled
}

/** Smooth settle that keeps up with fast swipe-to-top gestures. */
const SPRING = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"

/**
 * A dark pill floating over the top of the page: the brand, three section links,
 * GitHub and Install. Once the page scrolls it tucks in like the Dynamic Island:
 * the name and section links fold away horizontally while the pill height stays fixed.
 */
export function LandingNav() {
  const compact = useScrolled(COMPACT_AFTER, EXPAND_BELOW)
  return (
    <nav aria-label="Main" className="fixed inset-x-0 top-4 z-50 flex justify-center px-3 sm:top-5">
      <div
        data-compact={compact || undefined}
        className={cn(
          "flex items-center gap-1 rounded-full bg-[#1c1b1a]/96 p-1.5 text-white transition-[transform,box-shadow]",
          SPRING,
          compact
            ? "translate-y-0 shadow-[0_6px_18px_rgb(0_0_0/0.22),0_0_0_1px_rgb(255_255_255/0.06)_inset]"
            : "shadow-[0_8px_24px_rgb(0_0_0/0.18),0_0_0_1px_rgb(255_255_255/0.06)_inset] sm:translate-y-1",
        )}
      >
        <div className="flex items-center">
          <Link to="/" className="flex items-center rounded-full">
            <span className="flex size-8 shrink-0 items-center justify-center">
              <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-6" />
            </span>
            <span className={cn("grid transition-[grid-template-columns,opacity]", SPRING, compact ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100")}>
              <span className="min-w-0 overflow-hidden">
                <span className="block pr-2.5 pl-1 text-sm font-medium whitespace-nowrap">Underleaf</span>
              </span>
            </span>
          </Link>
          <span aria-hidden={compact || undefined} className={cn("hidden transition-[grid-template-columns,opacity] md:grid", SPRING, compact ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100")}>
            <span className="min-w-0 overflow-hidden">
              <span className="flex items-center pr-1">
                {LINKS.map((link) => (
                  <a key={link.href} href={link.href} tabIndex={compact ? -1 : undefined} className="rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                    {link.label}
                  </a>
                ))}
              </span>
            </span>
          </span>
        </div>
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="GitHub" className="flex size-8 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white">
          <GithubLogoIcon className="size-4" />
        </a>
        <a href="#install" className="flex h-8 shrink-0 items-center rounded-full bg-white px-3.5 text-sm font-medium text-[#1c1b1a] transition-opacity hover:opacity-90">
          Install
        </a>
      </div>
    </nav>
  )
}
