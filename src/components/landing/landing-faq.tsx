import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { SectionHeading } from "@/components/landing/section-heading"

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
    question: "Can I import existing documents?",
    answer:
      "Yes. Bring in Word files, Markdown and images as documents you can edit.",
  },
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Claude, Codex and Antigravity. Underleaf installs and signs in to the ones you choose the first time you open it, and you pick one in the side panel. Claude and Codex can also use Underleaf from your terminal, without the app open.",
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
    answer: "Yes. It is on GitHub at github.com/underleafapp/underleaf.",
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
    <section className="w-full max-w-lg mx-auto">
      <SectionHeading
        title="Questions"
        className="mb-10"
      />

      <Accordion className="w-full">
        {FAQ_ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionTrigger>{item.question}</AccordionTrigger>
            <AccordionContent>{item.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
