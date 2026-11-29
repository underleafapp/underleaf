import type { CSSProperties } from "react"
import { CloudSlashIcon, LockKeyIcon, UserCircleDashedIcon, WifiSlashIcon } from "@phosphor-icons/react"
import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { TextLines } from "@/components/landing/landing-art"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

/** The home screen `underleaf` opens: the documents in this folder. */
function LocalArt() {
  const docs = ["Thesis draft", "Lab report 4", "Grant proposal"]
  return (
    <div className="relative overflow-hidden rounded-xl bg-[#f4f4f5] px-4 pt-4 sm:px-5 sm:pt-5">
      <div className="relative z-10 -mb-2.5 ml-auto mr-3 flex w-max items-center gap-1.5 rounded-lg bg-[#1d1d1f] px-3 py-1.5 font-mono text-[11px] text-white/90 shadow-lg">
        <span className="text-[#f0a46e]">$</span> underleaf
      </div>
      <div className="rounded-t-lg bg-white px-4 pt-3.5 pb-0 ring-1 ring-[rgb(15_15_25/0.08)] [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-title text-[15px] text-foreground">Your documents</p>
            <p className="font-mono text-[10px] text-muted-foreground">~/papers</p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 rounded-md bg-[#d96a2b] px-2 py-1 text-[10px] font-medium text-white">+ New document</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2.5 pb-3">
          {docs.map((name, index) => (
            <div key={name} className="landing-line min-w-0" style={{ "--line-delay": `${200 + index * 120}ms` } as CSSProperties}>
              <div className="rounded-md bg-[#f4f4f5] px-2.5 pt-2.5">
                <div className="space-y-1 rounded-t-sm bg-white px-2 pt-2 pb-3 shadow-sm">
                  <div className="h-1.5 w-3/4 rounded-full bg-foreground/60" />
                  <TextLines widths={[100, 90, 96, 70]} tone="paper" />
                </div>
              </div>
              <p className="mt-1.5 truncate text-[10.5px] font-medium text-foreground">{name}</p>
              <p className="flex items-center gap-1 text-[9.5px] text-muted-foreground"><WifiSlashIcon className="size-2.5" /> On this computer</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const PRIVACY_POINTS = [
  { icon: UserCircleDashedIcon, title: "No account", description: "Install it and start writing. There is nothing to sign up for." },
  { icon: CloudSlashIcon, title: "Nothing in the cloud", description: "Your documents are files in a folder you choose, and they never leave your computer." },
  { icon: LockKeyIcon, title: "Your agent, your plan", description: "Your agent works under your own account, with no one in between." },
]

export function LandingPrivacy() {
  return (
    <section id="private" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Private by default"
        description="Underleaf runs on your computer and works offline."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 gap-4 md:grid-cols-5">
        <Reveal className={cn(landingPaperCard, "p-6 md:col-span-3 md:p-7")}>
          <LocalArt />
        </Reveal>
        <div className="grid gap-4 md:col-span-2">
          {PRIVACY_POINTS.map((point, index) => (
            <Reveal key={point.title} delay={120 * (index + 1)} className={cn(landingPaperCard, "flex gap-3.5 p-5")}>
              <point.icon className="mt-0.5 size-5 shrink-0 text-foreground/70" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">{point.title}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">{point.description}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
