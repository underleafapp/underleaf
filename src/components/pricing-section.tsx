import { Link, useNavigate } from "@tanstack/react-router"
import { CheckIcon, RocketIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { useState } from "react"

import { useAuth } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { SignInDialog } from "@/components/sign-in-dialog"
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { cn } from "@/lib/utils"
import { SectionHeading } from "@/components/landing/section-heading"

export interface Tier {
  id: "free" | "premium" | "ultra"
  name: string
  price: string
  accent: string
  highlighted?: boolean
  badge?: { label: string; className: string }
  features: string[]
}

export const TIERS: Tier[] = [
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
      "Advanced reasoning AI Agent",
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

function SubscribeButton({ user, onSignIn }: { user: ReturnType<typeof useAuth>["user"]; onSignIn: () => void }) {
  const navigate = useNavigate()

  if (user?.plan === "premium") {
    return (
      <Link to="/home" className="w-full h-10">
        <Button variant="default" className="w-full h-10 bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]">Go to Editor</Button>
      </Link>
    )
  }

  return (
    <Button variant="default" className="w-full h-10 bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]" onClick={() => {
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

export function PricingSection({ className }: { className?: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [signInOpen, setSignInOpen] = useState(false)

  const renderCta = (tier: Tier) => {
    if (tier.id === "free") {
      return (
        <Button variant="default" className="w-full h-10 bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]" onClick={() => {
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
      <Button variant="default" className="w-full h-10 bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]" onClick={() => toast.info("Ultra is coming soon! We'll announce when it's ready.")}>
        <RocketIcon data-icon="inline-start" className="size-3.5" />
        Coming Soon
      </Button>
    )
  }

  return (
    <div id="pricing" className={cn("relative w-full max-w-5xl mx-auto mt-16 md:mt-24", className)}>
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
        <div className="relative z-10 mb-14 max-w-2xl mx-auto">
          <SectionHeading
            title="Simple, transparent pricing"
            description="Start free, upgrade when you need more."
          />
        </div>

        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8 max-w-5xl mx-auto">
          {TIERS.map((tier) => (
            <div
              key={tier.id}
              className={cn(
                "relative h-full flex flex-col rounded-2xl p-7 md:p-8 gap-7 transition-all duration-300 ease-out",
                tier.highlighted
                  ? "bg-foreground/[0.05] dark:bg-neutral-800/70 shadow-[0_24px_64px_-36px_rgba(0,0,0,0.35)] md:-my-4 md:py-10 md:pb-8"
                  : "bg-muted/40 dark:bg-neutral-800/40 hover:bg-muted/60 dark:hover:bg-neutral-800/50",
              )}
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold tracking-tight text-foreground/80">
                    {tier.name}
                  </h3>
                  {tier.highlighted && (
                    <span className="text-[10px] font-medium px-2.5 py-1 rounded-full bg-primary text-primary-foreground">
                      Most Popular
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-4xl md:text-5xl font-pixel tracking-tight text-foreground">{tier.price}</span>
                  <span className="text-xs text-muted-foreground font-medium ml-1">/month</span>
                </div>
              </div>

              <ul className="space-y-2.5 flex-1">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5">
                    <CheckIcon weight="bold" className={cn("mt-0.5 size-3.5 shrink-0", tier.accent)} />
                    <span className="text-xs text-foreground/80">{feature}</span>
                  </li>
                ))}
              </ul>

              <div className={cn("pt-1", tier.highlighted && "md:mb-4")}>
                {renderCta(tier)}
              </div>
            </div>
          ))}
        </div>
      </div>
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to subscribe or manage your plan." />
    </div>
  )
}
