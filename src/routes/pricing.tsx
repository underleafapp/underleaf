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
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
})

function SubscribeButton({ user, onSignIn }: { user: ReturnType<typeof useAuth>["user"]; onSignIn: () => void }) {
  const navigate = useNavigate()

  if (user?.plan === "premium") {
    return (
      <Link to="/home" className="w-full">
        <Button variant="default" className="w-full">Go to Editor</Button>
      </Link>
    )
  }

  return (
    <Button variant="default" className="w-full" onClick={() => {
      if (user) {
        navigate({ to: "/home" })
      } else {
        onSignIn()
      }
    }}>
      Start free trial
    </Button>
  )
}

interface Tier {
  id: "free" | "premium" | "ultra"
  name: string
  price: string
  accent: string
  highlighted?: boolean
  badge?: { label: string; className: string }
  features: string[]
}

const TIERS: Tier[] = [
  {
    id: "free",
    name: "Free",
    price: "0 INR",
    accent: "text-slate-400",
    features: [
      "Up to 50 blocks per document",
      "Up to 30 images per document",
      "10 saved documents",
      "Unlimited PDF downloads",
      "50 DOCX exports / week",
      "Access to basic AI models",
      "Daily AI allowance for the AI Agent",
    ],
  },
  {
    id: "premium",
    name: "Premium",
    price: "199 INR",
    accent: "text-blue-500",
    highlighted: true,
    features: [
      "Everything in Free",
      "Unlimited blocks & images",
      "Advanced reasoning model with adjustable reasoning effort",
      "Higher AI limits and priority capacity during peak times",
      "50 saved documents",
      "200 DOCX exports / week",
      "Custom Templates",
      "Priority support",
    ],
  },
  {
    id: "ultra",
    name: "Ultra",
    price: "XXX INR",
    accent: "text-amber-500",
    features: [
      "Everything in Premium",
      "Maximum AI limits and capacity",
      "Unlimited saved drafts & version history",
      "Unlimited DOCX export",
      "Dedicated support with 24h response SLA",
    ],
  },
]

function PricingPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [signInOpen, setSignInOpen] = useState(false)

  const renderCta = (tier: Tier) => {
    if (tier.id === "free") {
      return (
        <Button variant="default" className="w-full" onClick={() => {
          if (user) {
            navigate({ to: "/home" })
          } else {
            setSignInOpen(true)
          }
        }}>
          {user ? "Go to Editor" : "Sign in"}
        </Button>
      )
    }
    if (tier.id === "premium") {
      return <SubscribeButton user={user} onSignIn={() => setSignInOpen(true)} />
    }
    return (
      <Button variant="default" className="w-full" onClick={() => toast.info("Ultra is coming soon! We'll announce when it's ready.")}>
        <RocketIcon data-icon="inline-start" className="size-3.5" />
        Coming Soon
      </Button>
    )
  }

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
        <div id="pricing" className="relative w-full max-w-5xl mx-auto mt-16 md:mt-24">
          <div className="relative">
            <DotGridSpotlight
              dotColor="rgba(255, 255, 255, 0.06)"
              activeDotColor="rgba(255, 255, 255, 0.16)"
              spacing={14}
              baseRadius={1.2}
              activeRadius={2}
              interactionRadius={160}
              ambient
            />
            <div className="relative z-10 mb-10 max-w-lg mx-auto">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-background px-6 text-sm sm:text-base md:text-lg font-semibold text-foreground/80 tracking-widest uppercase font-pixel">Pricing</span>
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
              {TIERS.map((tier) => (
                <Card
                  key={tier.id}
                  size="sm"
                  className={cn(
                    "relative h-full flex flex-col bg-card dark:bg-neutral-800 ring-1 ring-foreground/10 dark:ring-neutral-700/80 transition-all duration-300 ease-out hover:ring-foreground/20 hover:shadow-[0_12px_40px_-16px_rgba(255,255,255,0.15)]",
                    tier.highlighted && "ring-2 ring-blue-500/50 dark:ring-blue-500/40 hover:ring-blue-500/80 hover:shadow-[0_12px_48px_-16px_rgba(59,130,246,0.4)]",
                  )}
                >
                  <CardHeader className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="font-pixel text-xs tracking-wider uppercase text-foreground/80">
                        {tier.name}
                      </CardTitle>
                      {tier.badge && (
                        <span className={cn("text-[10px] font-medium px-2 py-0.5 rounded-full inline-flex items-center shrink-0", tier.badge.className)}>
                          {tier.badge.label}
                        </span>
                      )}
                    </div>
                    <CardDescription className="mt-1">
                      <span className="font-pixel text-4xl md:text-5xl tracking-tight text-foreground">{tier.price}</span>
                      <span className="text-xs text-muted-foreground font-medium ml-1">/month</span>
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2.5 flex-1">
                    {tier.features.map((feature) => (
                      <div key={feature} className="flex items-start gap-2.5">
                        <CheckIcon weight="bold" className={cn("mt-0.5 size-3.5 shrink-0", tier.accent)} />
                        <span className="text-xs text-foreground/80">{feature}</span>
                      </div>
                    ))}
                  </CardContent>
                  <CardFooter className="border-t-0 bg-transparent">
                    {renderCta(tier)}
                  </CardFooter>
                </Card>
              ))}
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
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to subscribe or manage your plan." />
    </div>
  )
}
