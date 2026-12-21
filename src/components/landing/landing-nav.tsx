import { useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { GithubLogoIcon } from "@underleaf/document-export/product-icons"
import { GITHUB_URL } from "@/components/landing/github-link"
import { cn } from "@/lib/utils"

const LINKS = [
  { label: "Features", href: "#features" },
  { label: "App", href: "#app" },
  { label: "Templates", href: "#templates" },
  { label: "Open source", href: "#open-source" },
  { label: "Questions", href: "#questions" },
]

/** Past this many pixels of scroll the nav tucks itself in. */
const COMPACT_AFTER = 48

/** True once the page has scrolled past the top. One passive listener, read once per frame. */
function useScrolled(threshold: number): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      setScrolled(window.scrollY > threshold)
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
  }, [threshold])
  return scrolled
}

/** The island's spring: quick out, long settle. */
const SPRING = "duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]"

/**
 * A dark pill floating over the top of the page: the brand, the sections and
 * Install. Once the page scrolls it tucks in like the Dynamic Island: the
 * name and the section links fold away, leaving the icon, GitHub and Install.
 */
export function LandingNav() {
  const compact = useScrolled(COMPACT_AFTER)
  return (
    <nav aria-label="Main" className={cn("fixed inset-x-0 z-50 flex justify-center px-3 transition-[top]", SPRING, compact ? "top-3" : "top-4 sm:top-6")}>
      <div
        data-compact={compact || undefined}
        className={cn(
          "flex items-center rounded-full bg-[#1c1b1a]/95 text-white shadow-[0_8px_24px_rgb(0_0_0/0.18),0_0_0_1px_rgb(255_255_255/0.06)_inset] backdrop-blur transition-[padding,gap,box-shadow]",
          SPRING,
          compact ? "gap-0.5 p-1 shadow-[0_6px_18px_rgb(0_0_0/0.22),0_0_0_1px_rgb(255_255_255/0.06)_inset]" : "gap-1 p-1.5",
        )}
      >
        <Link to="/" className={cn("flex items-center rounded-full py-1 pl-1 transition-[padding]", SPRING, compact ? "pr-1" : "pr-3")}>
          <img src="/underleaf-app-icon.svg?v=2" alt="" className={cn("transition-[width,height]", SPRING, compact ? "size-6" : "size-7")} />
          <span className={cn("grid transition-[grid-template-columns,opacity,margin]", SPRING, compact ? "ml-0 grid-cols-[0fr] opacity-0" : "ml-2 grid-cols-[1fr] opacity-100")}>
            <span className="overflow-hidden text-sm font-medium whitespace-nowrap">Underleaf</span>
          </span>
        </Link>
        <span aria-hidden={compact || undefined} className={cn("hidden transition-[grid-template-columns,opacity] md:grid", SPRING, compact ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100")}>
          <span className="flex overflow-hidden">
            {LINKS.map((link) => (
              <a key={link.href} href={link.href} tabIndex={compact ? -1 : undefined} className="rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                {link.label}
              </a>
            ))}
          </span>
        </span>
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="GitHub" className="flex size-8 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white">
          <GithubLogoIcon className="size-4" />
        </a>
        <a href="#install" className={cn("flex items-center rounded-full bg-white text-sm font-medium text-[#1c1b1a] transition-[height,padding,margin,opacity] hover:opacity-90", SPRING, compact ? "ml-0.5 h-8 px-3.5" : "ml-1 h-9 px-4")}>
          Install
        </a>
      </div>
    </nav>
  )
}
