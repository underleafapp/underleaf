import type { CSSProperties } from "react"
import { FolderIcon } from "@phosphor-icons/react"
import { Reveal } from "@/components/landing/motion"

const FILES = ["Thesis draft", "Lab report 4", "Grant proposal", "Resume"]

const PRIVACY_POINTS = [
  { title: "No account", description: "Install it and start writing. There is nothing to sign up for." },
  { title: "Nothing in the cloud", description: "Your documents are files in a folder you choose, and they never leave your computer." },
  { title: "Your agent, your plan", description: "Your agent works under your own account, with no one in between." },
]

/** A folder on this computer with a few documents in it. */
function Folder() {
  return (
    <div className="mt-12 md:mt-16">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <FolderIcon className="size-4" />
        <span className="font-mono">~/papers</span>
        <span className="ml-auto rounded-md bg-[#1d1d1f] px-2.5 py-1 font-mono text-[11px] text-white/90"><span className="text-[#f0a46e]">$</span> underleaf</span>
      </div>
      <Reveal className="mt-4 grid grid-cols-2 gap-6 border-t border-[rgb(15_15_25/0.1)] pt-6 sm:grid-cols-4 dark:border-white/10">
        {FILES.map((name, index) => (
          <div key={name} className="landing-line" style={{ "--line-delay": `${150 + index * 110}ms` } as CSSProperties}>
            <div className="mx-auto aspect-[1/1.3] w-full max-w-[120px] rounded-[3px] bg-white p-3 shadow-page ring-1 ring-black/5 dark:bg-[oklch(0.95_0_0)]" aria-hidden>
              <div className="h-1.5 w-3/4 rounded-full bg-neutral-700" />
              <div className="mt-2 space-y-1">
                {[100, 92, 97, 84, 100, 70].map((width, line) => <div key={line} className="h-[3px] rounded-full bg-neutral-200" style={{ width: `${width}%` }} />)}
              </div>
            </div>
            <p className="mt-3 text-center text-sm font-medium text-foreground">{name}</p>
            <p className="text-center font-mono text-[11px] text-muted-foreground">{name.toLowerCase().replaceAll(" ", "-")}.underleaf</p>
          </div>
        ))}
      </Reveal>
    </div>
  )
}

/** Privacy told as a statement, a real folder and three plain lines. */
export function LandingPrivacy() {
  return (
    <section id="private" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <Reveal as="p" className="text-xs font-semibold uppercase tracking-[0.2em] text-[#d96a2b]">Private by default</Reveal>
      <Reveal as="h2" delay={100} className="mt-4 font-display text-4xl font-normal leading-[1.1] text-foreground sm:text-5xl md:text-6xl">
        Your documents are files.
        <br />
        <span className="text-foreground/55">In a folder.</span>
        <br />
        <span className="text-foreground/30">On your computer.</span>
      </Reveal>
      <Reveal as="p" delay={200} className="mt-5 text-base text-muted-foreground md:text-lg">Underleaf runs on your computer and works offline.</Reveal>

      <Folder />

      <div className="mt-14 grid gap-8 sm:grid-cols-3 sm:gap-10">
        {PRIVACY_POINTS.map((point, index) => (
          <Reveal key={point.title} delay={100 * index} className="space-y-1.5">
            <h3 className="text-sm font-semibold text-foreground">{point.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{point.description}</p>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
