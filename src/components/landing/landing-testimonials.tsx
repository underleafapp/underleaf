import { SectionTitle } from "@/components/landing/landing-card"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const TESTIMONIALS = [
  {
    authorName: "Tanmay Aaglave",
    authorTagline: "Student",
    quote: "No more formatting hell. Doing college assignments actually feels clean now.",
    span: "lg:col-span-2",
  },
  {
    authorName: "Dhruv Jain",
    authorTagline: "Student",
    quote: "Fuck MS Word. Underleaf is just so much better and more intuitive.",
    span: "lg:col-span-2",
  },
  {
    authorName: "Piyush Aggarwal",
    authorTagline: "Student",
    quote: "How the hell is this so smooth? The PDF compiles literally instantly.",
    span: "lg:col-span-2",
  },
  {
    authorName: "early.tools",
    authorTagline: "Shared by early.tools",
    quote: "Write in blocks: text, code, math, charts, screenshots, and get a PDF that looks designed. Tell the AI what to change and review it before it lands.",
    span: "lg:col-span-3",
  },
  {
    authorName: "Pranav",
    authorTagline: "Student",
    quote: "I’m getting 10/10 in lab assignments while my friends are getting 9 or 8. I don’t know why?",
    span: "lg:col-span-3",
  },
]

/** Every quote at once, each on its own card, set like a clipping. */
export function LandingTestimonials() {
  return (
    <section className="w-full">
      <SectionTitle title="What students say." />

      <div className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-14 md:gap-5 lg:grid-cols-6">
        {TESTIMONIALS.map((item, index) => (
          <Reveal
            as="figure"
            key={item.authorName}
            delay={(index % 3) * 100}
            className={cn("flex flex-col justify-between gap-8 rounded-[24px] bg-white p-6 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:p-7", item.span)}
          >
            <blockquote className="font-display text-[1.45rem] leading-snug text-foreground text-pretty">
              <span className="text-[#d96a2b]" aria-hidden>“</span>
              {item.quote}
              <span className="text-[#d96a2b]" aria-hidden>”</span>
            </blockquote>
            <figcaption className="flex items-center gap-3 border-t border-[rgb(15_15_25/0.07)] pt-5">
              <DoodleAvatar name={item.authorName} className="size-9" />
              <span>
                <span className="block text-sm font-medium text-foreground">{item.authorName}</span>
                <span className="block text-xs text-muted-foreground">{item.authorTagline}</span>
              </span>
            </figcaption>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
