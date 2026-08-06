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
      "Underleaf is an in-browser document editor for creating beautiful, polished PDFs. You compose documents using 24 modular blocks (cover pages, sections, code blocks, images, math, charts, tables, and more), arrange them on a visual canvas, and generate beautiful PDFs.",
  },
  {
    value: "how-pdf",
    question: "How does PDF compilation work?",
    answer:
      "PDF compilation happens entirely inside your browser. No files are sent to a remote server for rendering. Document generation is done locally on your machine for instant live previews and total privacy.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "Underleaf compiles your document into a crisp, high-resolution vector PDF with professional document typography. You can also export to fully formatted DOCX with headings, tables, headers, and page numbers. Adjust paper size (A4, US Letter, Legal, and more), margins, and compression before download. DOCX export is available on all plans, with weekly limits (50 on Free, 200 on Premium).",
  },
  {
    value: "import",
    question: "Can I import existing documents?",
    answer:
      "Yes! You can import .docx files, extract text from PDFs, or drop in code files with auto-detected languages. Drag and drop files straight onto your dashboard to get started instantly.",
  },
  {
    value: "cost",
    question: "Is Underleaf free?",
    answer:
      "Underleaf has a free plan with up to 50 blocks, 30 images per document, and 10 saved documents. Premium at \u20B9199/month unlocks unlimited blocks & images, an advanced reasoning model, higher DOCX export limits, and template marketplace publishing, with a 7-day free trial. Ultra (coming soon) will offer maximum AI limits and dedicated support.",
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
