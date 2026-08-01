import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { CheckIcon, RocketIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { useState } from "react"

import { useAuth } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { SignInDialog } from "@/components/sign-in-dialog"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
})

function SubscribeButton({ user, onSignIn }: { user: ReturnType<typeof useAuth>["user"]; onSignIn: () => void }) {
  const navigate = useNavigate()

  if (user?.plan === "premium") {
    return (
      <Link to="/home" className="w-full">
        <Button variant="default" className="w-full text-xs">Go to Editor</Button>
      </Link>
    )
  }

  return (
    <Button variant="default" className="w-full text-xs" onClick={() => {
      if (user) {
        navigate({ to: "/home" })
      } else {
        onSignIn()
      }
    }}>
      {user ? "Start free trial" : "Sign in"}
    </Button>
  )
}

function PricingPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [signInOpen, setSignInOpen] = useState(false)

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
          <span className="text-foreground/20">|</span>
          <Link
            to="/blog"
            className="inline-flex items-center text-sm text-foreground/50 hover:text-foreground transition-colors"
          >
            Blog
          </Link>
        </div>
      </nav>

      <main className="relative z-10 flex flex-col items-center w-full max-w-5xl px-6 pb-20 mx-auto flex-1">
        <div id="pricing" className="relative w-full max-w-5xl mx-auto mt-16 md:mt-24">
          <div className="absolute -inset-12 bg-gradient-to-b from-primary/[0.03] via-transparent to-transparent rounded-3xl blur-3xl pointer-events-none" />
          <div className="relative mb-10 max-w-lg mx-auto">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">Pricing</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
            <div>
              <Card size="sm" className="relative h-full flex flex-col ring-0 bg-card/40">
                <CardHeader>
                  <CardTitle className="font-pixel text-xs tracking-wider uppercase text-muted-foreground/80">
                    Free
                  </CardTitle>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">0 INR</span>
                    <span className="text-xs text-muted-foreground ml-1 font-medium">/month</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Up to 50 blocks per document",
                    "Up to 30 images per document",
                    "10 saved documents",
                    "Unlimited PDF downloads",
                    "50 DOCX exports / week",
                    "4x higher AI Agent usage",
                    "Access to intelligent OpenAI models",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                       <CheckIcon className="mt-0.5 size-3.5 text-primary/70 shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter className="border-t-0">
                  <Button variant="outline" className="w-full text-xs" onClick={() => {
                    if (user) {
                      navigate({ to: "/home" })
                    } else {
                      setSignInOpen(true)
                    }
                  }}>
                    {user ? "Go to Editor" : "Sign in"}
                  </Button>
                </CardFooter>
              </Card>
            </div>

            <div>
              <Card size="sm" className="relative h-full flex flex-col overflow-hidden ring-0 bg-primary/[0.08]">
                <div className="absolute inset-0 bg-[radial-gradient(var(--primary)_1px,transparent_1px)] [background-size:20px_20px] opacity-[0.12] dark:opacity-[0.15] pointer-events-none" />
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="font-pixel text-xs tracking-wider uppercase text-primary">
                      Premium
                    </CardTitle>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-600 dark:text-orange-400 dark:bg-orange-500/15 border-none inline-flex items-center shrink-0">7-day free trial</span>
                  </div>
                  <CardDescription className="mt-1 flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">99 INR</span>
                    <span className="text-xs text-muted-foreground font-medium">/month</span>
                    </div>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Everything in Free",
                    "Unlimited blocks & images",
                    "5x higher daily AI Agent usage",
                    "Higher daily AI limits and fallback capacity",
                    "200 DOCX exports / week",
                    "Custom Templates",
                    "Priority support",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                       <CheckIcon className="mt-0.5 size-3.5 text-primary shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter className="border-t-0">
                  <SubscribeButton user={user} onSignIn={() => setSignInOpen(true)} />
                </CardFooter>
              </Card>
            </div>

            <div>
              <Card size="sm" className="relative h-full flex flex-col overflow-hidden ring-0 bg-card/40">
                <div className="absolute inset-0 bg-[radial-gradient(var(--primary)_1px,transparent_1px)] [background-size:16px_16px] opacity-[0.06] dark:opacity-[0.08] pointer-events-none" />
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,oklch(0.65_0.15_280/0.12),oklch(0.65_0.15_330/0.06),transparent_60%)] pointer-events-none" />
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="font-pixel text-xs tracking-wider uppercase text-foreground/80">
                      Ultra
                    </CardTitle>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 dark:bg-emerald-500/15 inline-flex items-center shrink-0">Coming Soon</span>
                  </div>
                  <CardDescription className="mt-1">
                    <span className="font-pixel text-3xl tracking-tight text-foreground">XXX INR</span>
                    <span className="text-xs text-muted-foreground font-medium ml-1">/month</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 flex-1">
                  {[
                    "Everything in Premium",
                    "10× higher AI Agent limits",
                    "Unlimited saved drafts & version history",
                    "Unlimited DOCX export",
                    "Dedicated support with 24h response SLA",
                  ].map((feature) => (
                    <div key={feature} className="flex items-start gap-2.5">
                      <CheckIcon className="mt-0.5 size-3.5 text-primary/60 shrink-0" weight="regular" />
                      <span className="text-xs text-foreground/80">{feature}</span>
                    </div>
                  ))}
                </CardContent>
                <CardFooter className="border-t-0">
                  <Button variant="outline" className="w-full text-xs" onClick={() => toast.info("Ultra is coming soon! We'll announce when it's ready.")}>
                    <RocketIcon data-icon="inline-start" className="size-3" />
                    Coming Soon
                  </Button>
                </CardFooter>
              </Card>
            </div>
          </div>
        </div>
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
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" />
    </div>
  )
}
