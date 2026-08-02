import { createFileRoute, Link } from "@tanstack/react-router"
import { PricingSection } from "@/components/pricing-section"

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
})

function PricingPage() {
  return (
    <div className="dark relative flex flex-col min-h-screen bg-background text-foreground overflow-hidden">
      <nav className="relative z-10 flex items-center justify-between w-full max-w-5xl px-6 py-3 md:py-5 mx-auto">
        <Link to="/" className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            Home
          </Link>
        </div>
      </nav>

      <main className="relative z-10 flex flex-col items-center w-full max-w-5xl px-6 pb-20 mx-auto flex-1">
        <PricingSection />
      </main>

      <footer className="relative z-10 w-full max-w-5xl px-6 py-10 mx-auto">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 border-t border-border/50">
          <div className="flex items-center gap-4 text-xs text-foreground/40 font-pixel">
            <span>&copy; {new Date().getFullYear()} Underleaf. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Home</Link>
            <Link to="/privacy" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Privacy Policy</Link>
            <Link to="/terms" className="text-xs text-foreground/50 hover:text-foreground transition-colors">Terms of Service</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
