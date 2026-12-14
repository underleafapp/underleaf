import { Link } from "@tanstack/react-router"
import { TwitterLogo, GithubLogo, InstagramLogo } from "@phosphor-icons/react"

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Install", href: "#install" },
      { label: "Features", href: "/#features" },
      { label: "Templates", href: "/#templates" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Help Center", to: "/help" },
      { label: "Releases", href: "https://github.com/underleafapp/underleaf/releases" },
    ],
  },
  {
    title: "Contact",
    links: [
      { label: "Contact", href: "mailto:contact@underleaf.xyz" },
      { label: "Support", href: "mailto:support@underleaf.xyz" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy Policy", to: "/privacy" },
      { label: "Terms of Service", to: "/terms" },
    ],
  },
]

const SOCIAL = [
  { label: "Twitter", href: "https://x.com/underleafapp", icon: TwitterLogo },
  { label: "GitHub", href: "https://github.com/underleafapp/underleaf", icon: GithubLogo },
  { label: "Instagram", href: "https://instagram.com/underleafapp", icon: InstagramLogo },
]

export function LandingFooter() {
  return (
    <footer className="relative z-10 mt-10 w-full border-t border-[rgb(15_15_25/0.06)] bg-[oklch(0.945_0.004_80)]">
      <div className="mx-auto grid w-full max-w-[82rem] gap-12 px-6 pt-14 pb-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:px-10">
        <div className="space-y-5">
          <Link to="/" className="flex items-center gap-2">
            <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-8" />
            <span className="font-display text-2xl">Underleaf</span>
          </Link>
          <div className="flex items-center gap-1">
            {SOCIAL.map((item) => (
              <a key={item.label} href={item.href} aria-label={item.label} className="flex size-8 items-center justify-center rounded-lg text-foreground/40 transition-colors hover:bg-foreground/5 hover:text-foreground">
                <item.icon weight="fill" className="size-4" />
              </a>
            ))}
          </div>
          <div className="flex items-center gap-3 text-xs text-foreground/45">
            <span>&copy; {new Date().getFullYear()} Underleaf. Free and open source under the GPL.</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          {FOOTER_COLUMNS.map((column) => (
            <div key={column.title} className="space-y-3">
              <h4 className="text-xs font-medium text-foreground/45">{column.title}</h4>
              <ul className="space-y-2">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {"to" in link ? (
                      <Link to={link.to} className="text-sm text-foreground/75 transition-colors hover:text-foreground">
                        {link.label}
                      </Link>
                    ) : (
                      <a href={link.href} className="text-sm text-foreground/75 transition-colors hover:text-foreground">
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[82rem] px-6 md:px-10">
        <div className="flex h-28 w-full select-none items-end overflow-hidden md:h-44">
          <span aria-hidden className="block w-full translate-y-[0.18em] text-center font-display text-[clamp(5rem,19vw,16rem)] leading-none tracking-[-0.03em] text-foreground/[0.06]">Underleaf</span>
        </div>
      </div>
    </footer>
  )
}
