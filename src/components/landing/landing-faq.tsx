import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { SectionHeading } from "@/components/landing/section-heading"

const FAQ_ITEMS = [
  {
    value: "what-is",
    question: "What is Underleaf?",
    answer:
      "Underleaf is where you write papers, theses and reports, on your own or with your agent. Write in a visual editor or let your agent draft for you, then send a polished PDF or Word file.",
  },
  {
    value: "how-pdf",
    question: "Is my writing private?",
    answer:
      "Yes. Your documents live on your own computer and never leave it, and AI only sees the text you ask it to help with.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "PDF, Word, Markdown and HTML, plus images of any figure or equation. Set paper size and margins before you download, as often as you like.",
  },
  {
    value: "import",
    question: "Can I import existing documents?",
    answer:
      "Yes. Bring in Word files, PDFs, Markdown, code and images. Underleaf turns them into something you can edit, so you pick up where you left off instead of starting over.",
  },
  {
    value: "agents",
    question: "How do I connect my agent?",
    answer:
      "Copy the prompt near the top of this page and paste it into your agent. It installs Underleaf and connects itself, and from then on you can ask it to write, edit and check your documents.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "No. Install Underleaf and write on your own computer, offline, with version history and every export included.",
  },
  {
    value: "cost",
    question: "Is Underleaf free?",
    answer:
      "Yes. Every feature, with no plans and no limits.",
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
