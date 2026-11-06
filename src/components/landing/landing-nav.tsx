import { Link } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"

interface LandingNavProps {
  onSignIn: () => void
}

export function LandingNav({ onSignIn }: LandingNavProps) {
  return (
    <nav className="relative z-10 flex items-center justify-between w-full max-w-6xl px-6 py-4 md:py-6 mx-auto">
      <Link to="/" className="flex items-center gap-2">
        <img src="/underleaf-icon.png" alt="Underleaf" className="h-6" />
        <span className="text-base font-medium tracking-tight">Underleaf</span>
      </Link>
      <div className="flex items-center gap-4">
        <div className="hidden md:flex items-center gap-5 text-xs font-medium text-muted-foreground">
          <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
          <a href="#ai" className="hover:text-foreground transition-colors">Agents</a>
          <a href="#blocks" className="hover:text-foreground transition-colors">Blocks</a>
          <a href="#templates" className="hover:text-foreground transition-colors">Templates</a>
          <a href="#pricing" className="hover:text-foreground transition-colors">Pricing</a>
        </div>
        <Button variant="outline" className="hidden sm:block h-9 px-4 text-sm" onClick={onSignIn}>Start free</Button>
        <Button className="h-9 px-5 text-sm bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]" onClick={onSignIn}>
          Sign in
        </Button>
      </div>
    </nav>
  )
}
