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
      "Yes. Your documents are files on your own computer and Underleaf never uploads them. When you ask an agent for help, it is your own Claude Code or Codex doing the work, under your own account.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "PDF, Word, Markdown, HTML and LaTeX source with your bibliography and figures. Set paper size and margins before you download, as often as you like.",
  },
  {
    value: "import",
    question: "Can I import existing documents?",
    answer:
      "Yes. Bring in Word files, PDFs, Markdown, HTML, plain text and images. Underleaf turns them into something you can edit, so you pick up where you left off instead of starting over.",
  },
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Claude Code and Codex. If either is installed, pick it in the editor's side panel and ask away. You can also paste the prompt near the top of this page into your agent: it installs Underleaf and connects itself, so you can ask from your terminal too.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "No. Install Underleaf, type underleaf in a terminal, and your documents open in your browser. Everything runs on your computer, offline, with version history and every export included.",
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
