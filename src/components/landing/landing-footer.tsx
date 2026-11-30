import { Link } from "@tanstack/react-router"
import { TwitterLogo, GithubLogo, InstagramLogo } from "@phosphor-icons/react"
import { FluidGradientText } from "@/components/fluid-gradient-text"
import { ModeToggle } from "@/components/mode-toggle"

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Contact", href: "mailto:contact@underleaf.xyz" },
      { label: "Support", href: "mailto:support@underleaf.xyz" },
    ],
  },
  {
    title: "Resources",
    links: [{ label: "Help Center", to: "/help" }],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy Policy", to: "/privacy" },
      { label: "Terms of Service", to: "/terms" },
    ],
  },
  {
    title: "Social",
    links: [
      { label: "Twitter", href: "https://x.com/underleafapp" },
      { label: "GitHub", href: "https://github.com/underleafapp/underleaf" },
      { label: "Instagram", href: "https://instagram.com/underleafapp" },
    ],
  },
]

export function LandingFooter() {
  return (
    <footer className="relative z-10 w-full max-w-5xl px-6 py-16 mx-auto">
      <div className="relative w-full text-foreground mb-12">
        <div className="w-full h-32 md:h-48 flex items-end select-none">
          <FluidGradientText text="Underleaf" />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-12">
        {FOOTER_COLUMNS.map((column) => (
          <div key={column.title} className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground/80 uppercase tracking-wider">
              {column.title}
            </h4>
            <ul className="space-y-2">
              {column.links.map((link) => (
                <li key={link.label}>
                  {"to" in link ? (
                    <Link to={link.to} className="text-xs text-foreground/50 hover:text-foreground transition-colors">
                      {link.label}
                    </Link>
                  ) : (
                    <a href={link.href} className="text-xs text-foreground/50 hover:text-foreground transition-colors">
                      {link.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 border-t border-border/50">
        <div className="flex items-center gap-4 text-xs text-foreground/40">
          <span>&copy; {new Date().getFullYear()} Underleaf. All rights reserved.</span>
          <ModeToggle />
        </div>
        <div className="flex items-center gap-2">
          <a href="https://x.com/underleafapp" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
            <TwitterLogo weight="fill" className="size-3.5" />
          </a>
          <a href="https://github.com/underleafapp/underleaf" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
            <GithubLogo weight="fill" className="size-3.5" />
          </a>
          <a href="https://instagram.com/underleafapp" className="size-7 flex items-center justify-center rounded-lg text-foreground/40 hover:text-foreground hover:bg-foreground/5 transition-colors">
            <InstagramLogo weight="fill" className="size-3.5" />
          </a>
        </div>
      </div>
    </footer>
  )
}
