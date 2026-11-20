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
      "Underleaf is where you write papers, theses and reports, on your own or with your agent. Write in a visual editor or let your agent draft for you, then edit together and send a polished PDF or Word file.",
  },
  {
    value: "how-pdf",
    question: "Is my writing private?",
    answer:
      "Yes. Work on your own computer without an account and your files never leave it. When you sign in, your documents are yours alone until you choose to share them, and AI only sees the text you ask it to help with.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "PDF, Word, Markdown and HTML, plus images of any figure or equation. Set paper size and margins before you download. Word exports have weekly limits that depend on your plan; everything else is unlimited.",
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
      "Not to get started. Your agent can work on files on your own computer, offline, with version history and PDF export included. Sign in when you want to sync, write with others, or export to Word.",
  },
  {
    value: "collab",
    question: "Can I write with teammates?",
    answer:
      "Yes. Write in the same document at the same time, with your agent’s changes showing up as they happen. Every version is saved, so you can always go back.",
  },
  {
    value: "cost",
    question: "Is Underleaf free?",
    answer:
      "Underleaf has a free plan with up to 50 blocks per document, 30 images per document, 10 saved documents, and access to basic AI models. Premium is $5/month with a 7-day free trial and adds unlimited blocks and images, advanced AI, higher limits, custom templates, and priority support. Ultra is coming soon.",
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
