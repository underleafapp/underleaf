import { Reveal } from "@/components/landing/motion"

const FITS: ReadonlyArray<{ title: string; body: string }> = [
  { title: "Find any document", body: "Search for words inside your documents from Spotlight, and see one with a tap of the space bar, without opening it." },
  { title: "Pick up where you left off", body: "The documents you had open come back when you start Underleaf again." },
  { title: "Side by side", body: "Keep documents as tabs in one window, or put one next to your notes in Split View or Snap Layouts." },
  { title: "Your colors", body: "Underleaf follows your light or dark mode, your accent color and your highlight color." },
  { title: "Where you expect it", body: "Recent documents in the Dock and the taskbar, page previews in Finder and File Explorer, Share in the File menu." },
  { title: "A nudge when it matters", body: "If your agent finishes, or needs your OK, while you are in another app, you get a notification." },
]

/** How the app fits in on Mac, Windows and Linux, in plain words. */
export function NativeSection() {
  return (
    <section id="at-home" className="w-full scroll-mt-28">
      <Reveal as="h2" className="max-w-4xl font-display text-[clamp(2.25rem,4.6vw,3.9rem)] leading-[1.12] font-normal tracking-[-0.02em] text-foreground text-balance">
        At home on your Mac, PC or Linux.
      </Reveal>
      <Reveal as="p" delay={100} className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
        Underleaf is an app on your computer, not a website in a window. It works the way the rest of your computer does.
      </Reveal>
      <div className="mt-12 grid gap-x-10 gap-y-9 md:mt-14 md:grid-cols-3">
        {FITS.map((fit, index) => (
          <Reveal key={fit.title} delay={(index % 3) * 120}>
            <h3 className="text-lg font-medium text-foreground">{fit.title}</h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground text-pretty">{fit.body}</p>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
