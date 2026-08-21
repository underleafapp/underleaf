import {
  Marquee,
  MarqueeContent,
  MarqueeFade,
  MarqueeItem,
} from "@/components/kibo-ui/marquee"
import {
  Testimonial,
  TestimonialAuthor,
  TestimonialAuthorName,
  TestimonialAuthorTagline,
  TestimonialAvatar,
  TestimonialAvatarImg,
  TestimonialAvatarRing,
  TestimonialQuote,
} from "@/components/testimonial"
import { SectionHeading } from "@/components/landing/section-heading"

const TESTIMONIALS = [
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Tanmay%20Aaglave",
    authorName: "Tanmay Aaglave",
    authorTagline: "Student",
    quote: "No more formatting hell. Doing college assignments actually feels clean now.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Dhruv%20Jain",
    authorName: "Dhruv Jain",
    authorTagline: "Student",
    quote: "Fuck MS Word. Underleaf is just so much better and more intuitive.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Piyush%20Aggarwal",
    authorName: "Piyush Aggarwal",
    authorTagline: "Student",
    quote: "How the hell is this so smooth? The PDF compiles literally instantly.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/shapes/svg?seed=early.tools",
    authorName: "early.tools",
    authorTagline: "Shared by early.tools",
    quote: "Write in blocks: text, code, math, charts, screenshots, and get a PDF that looks designed. Tell the AI what to change and review it before it lands.",
  },
  {
    authorAvatar: "https://api.dicebear.com/10.x/dylan/svg?seed=Pranav",
    authorName: "Pranav",
    authorTagline: "Student",
    quote: "I’m getting 10/10 in lab assignments while my friends are getting 9 or 8. I don’t know why?",
  },
]

export function LandingTestimonials() {
  return (
    <section className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="Loved by students everywhere"
        className="mb-10 md:mb-14"
      />

      <div className="w-full bg-[oklch(0.97_0_0)] dark:bg-[oklch(0.12_0_0)] [&_.rfm-initial-child-container]:items-stretch! [&_.rfm-marquee]:items-stretch!">
        <Marquee className="border-y border-border/40">
          <MarqueeFade side="left" className="from-[oklch(0.97_0_0)] dark:from-[oklch(0.12_0_0)]" />
          <MarqueeFade side="right" className="from-[oklch(0.97_0_0)] dark:from-[oklch(0.12_0_0)]" />

          <MarqueeContent>
            {TESTIMONIALS.map((item) => (
              <MarqueeItem
                key={item.authorName}
                className="mx-0 h-full w-xs border-r border-border/40"
              >
                <div className="flex h-full flex-col">
                  <Testimonial>
                    <TestimonialQuote className="font-sans">
                      <p className="text-sm leading-relaxed">{item.quote}</p>
                    </TestimonialQuote>

                    <TestimonialAuthor>
                      <TestimonialAvatar>
                        <TestimonialAvatarImg src={item.authorAvatar} alt={`${item.authorName} avatar`} />
                        <TestimonialAvatarRing />
                      </TestimonialAvatar>

                      <TestimonialAuthorName>
                        {item.authorName}
                      </TestimonialAuthorName>

                      <TestimonialAuthorTagline>
                        {item.authorTagline}
                      </TestimonialAuthorTagline>
                    </TestimonialAuthor>
                  </Testimonial>
                </div>
              </MarqueeItem>
            ))}
          </MarqueeContent>
        </Marquee>
      </div>
    </section>
  )
}
