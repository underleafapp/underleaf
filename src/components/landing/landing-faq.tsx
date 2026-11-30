import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { SectionHeading } from "@/components/landing/section-heading"

const FAQ_ITEMS = [
  {
    value: "why",
    question: "Why not have my agent write LaTeX or Word?",
    answer:
      "It can, but it has to write code (LaTeX, or scripts that edit the Word file) and then render the document to check its work, and every step uses up your plan. In Underleaf it writes plain Markdown and is told about problems as it writes, so it finishes sooner and costs you less.",
  },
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
      "Yes: Word files, PDFs, Markdown, HTML, plain text and images, as documents you can edit.",
  },
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Claude and Codex. Pick one in the editor's side panel. The install prompt also connects your agent, so you can ask from your terminal too.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "No. Install it, type underleaf in a terminal, and your documents open.",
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
        title="Frequently asked questions"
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
