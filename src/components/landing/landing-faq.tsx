import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { SectionTitle } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"

const FAQ_ITEMS = [
  {
    value: "how-pdf",
    question: "Is my writing private?",
    answer:
      "Yes. Your documents stay on your computer and Underleaf never uploads them. Your agent works under your own account.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "A PDF that matches the page, or the Underleaf file itself, images included, to open on another computer.",
  },
  {
    value: "import",
    question: "Can I bring in what I’ve already written?",
    answer:
      "Paste Markdown and it becomes the page. You can also drop in images, import a BibTeX library, or open an Underleaf file from another computer.",
  },
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Claude, Codex, Antigravity and OpenCode. Underleaf installs and signs in to the ones you choose the first time you open it, and you pick one in the side panel. Claude, Codex, OpenCode and any other agent that speaks MCP can also use Underleaf from your terminal, without the app open.",
  },
  {
    value: "platforms",
    question: "Which computers does it run on?",
    answer:
      "Mac, Windows and Linux. The app keeps itself up to date.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "No. Install it, open it, and start writing.",
  },
  {
    value: "open-source",
    question: "Can I see the code?",
    answer: "Yes. It is on GitHub at github.com/underleafapp/underleaf, under the GPL.",
  },
  {
    value: "cost",
    question: "Is Underleaf free?",
    answer:
      "Yes. Every feature, no plans, no limits.",
  },
]

export function LandingFaq() {
  return (
    <section id="questions" className="grid w-full scroll-mt-28 gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-16">
      <SectionTitle title="Questions.">
        Anything else? Write to <a href="mailto:support@underleaf.xyz" className="text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">support@underleaf.xyz</a>.
      </SectionTitle>

      <Reveal delay={120} className="rounded-[24px] bg-white px-6 py-2 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:px-8">
        <Accordion className="w-full">
          {FAQ_ITEMS.map((item) => (
            <AccordionItem key={item.value} value={item.value} className="last:border-b-0">
              <AccordionTrigger className="py-4 text-[15px]">{item.question}</AccordionTrigger>
              <AccordionContent className="text-[15px] leading-relaxed text-muted-foreground">{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Reveal>
    </section>
  )
}
