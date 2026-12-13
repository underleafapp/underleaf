import { Link } from "@tanstack/react-router"
import { GithubLogoIcon } from "@phosphor-icons/react"
import { GITHUB_URL } from "@/components/landing/github-link"

const LINKS = [
  { label: "Features", href: "#features" },
  { label: "Templates", href: "#templates" },
  { label: "Open source", href: "#open-source" },
  { label: "Questions", href: "#questions" },
]

/** A dark pill floating over the top of the page: the brand, the sections and Install. */
export function LandingNav() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 top-4 z-50 flex justify-center px-3 sm:top-6">
      <div className="flex items-center gap-1 rounded-full bg-[#1c1b1a]/95 p-1.5 text-white shadow-[0_8px_24px_rgb(0_0_0/0.18),0_0_0_1px_rgb(255_255_255/0.06)_inset] backdrop-blur">
        <Link to="/" className="flex items-center gap-2 rounded-full py-1 pr-3 pl-1">
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-7" />
          <span className="text-sm font-medium">Underleaf</span>
        </Link>
        <span className="hidden items-center md:flex">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} className="rounded-full px-3 py-1.5 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white">
              {link.label}
            </a>
          ))}
        </span>
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="GitHub" className="flex size-8 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white">
          <GithubLogoIcon className="size-4" />
        </a>
        <a href="#install" className="ml-1 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-[#1c1b1a] transition-opacity hover:opacity-90">
          Install
        </a>
      </div>
    </nav>
  )
}
