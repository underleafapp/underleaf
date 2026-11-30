import { useRef, useState } from "react"
import { SectionHeading } from "@/components/landing/section-heading"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { useLoop } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const TESTIMONIALS = [
  {
    authorName: "Tanmay Aaglave",
    authorTagline: "Student",
    quote: "No more formatting hell. Doing college assignments actually feels clean now.",
  },
  {
    authorName: "Dhruv Jain",
    authorTagline: "Student",
    quote: "Fuck MS Word. Underleaf is just so much better and more intuitive.",
  },
  {
    authorName: "Piyush Aggarwal",
    authorTagline: "Student",
    quote: "How the hell is this so smooth? The PDF compiles literally instantly.",
  },
  {
    authorName: "early.tools",
    authorTagline: "Shared by early.tools",
    quote: "Write in blocks: text, code, math, charts, screenshots, and get a PDF that looks designed. Tell the AI what to change and review it before it lands.",
  },
  {
    authorName: "Pranav",
    authorTagline: "Student",
    quote: "I’m getting 10/10 in lab assignments while my friends are getting 9 or 8. I don’t know why?",
  },
]

/** One large quote at a time, set like an epigraph; the names below pick one. */
export function LandingTestimonials() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, TESTIMONIALS.length, 6500)
  const [picked, setPicked] = useState<number | null>(null)
  const current = picked ?? frame

  return (
    <section className="w-full max-w-4xl mx-auto">
      <SectionHeading title="What students say" className="mb-10 md:mb-14" />

      <div ref={ref} className="grid">
        {TESTIMONIALS.map((item, index) => (
          <figure
            key={item.authorName}
            aria-hidden={current !== index}
            className={cn("[grid-area:1/1] flex flex-col items-center text-center transition-all duration-700 ease-out", current === index ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 translate-y-3")}
          >
            <span className="font-display text-6xl leading-none text-[#d96a2b]/70" aria-hidden>“</span>
            <blockquote className="-mt-3 max-w-3xl font-display text-2xl leading-snug text-foreground text-balance sm:text-3xl md:text-[2.4rem]">
              <p>{item.quote}</p>
            </blockquote>
            <figcaption className="mt-8 flex items-center gap-3">
              <DoodleAvatar name={item.authorName} className="size-10" />
              <span className="text-left">
                <span className="block text-sm font-medium text-foreground">{item.authorName}</span>
                <span className="block text-xs text-muted-foreground">{item.authorTagline}</span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap justify-center gap-x-1 gap-y-2" role="tablist" aria-label="Quotes">
        {TESTIMONIALS.map((item, index) => (
          <button
            key={item.authorName}
            type="button"
            role="tab"
            aria-selected={current === index}
            onClick={() => setPicked(index)}
            className={cn("rounded-full px-3 py-1 text-xs transition-colors", current === index ? "bg-foreground/8 text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {item.authorName.split(" ")[0]}
          </button>
        ))}
      </div>
    </section>
  )
}
