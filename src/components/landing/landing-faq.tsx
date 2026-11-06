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
      "Underleaf is a document workspace for academic writing, built for people and their agents. Write on a visual canvas, or let Claude Code or Codex build the document through the Underleaf CLI or MCP. Either way you get structured blocks, live typesetting, version history, and a polished PDF, DOCX, Markdown, or HTML file.",
  },
  {
    value: "how-pdf",
    question: "How does PDF compilation work?",
    answer:
      "PDF compilation happens entirely inside your browser through a local typesetting engine. Your document does not need to be sent to a remote rendering server for the PDF to be generated. Cloud storage and AI features are separate parts of the app.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "You can export to a high-resolution PDF, fully formatted DOCX, Markdown, HTML, and per-node PNG or SVG assets. Adjust paper size, margins, and image compression before download. DOCX exports have weekly plan limits; Markdown, HTML, and per-node exports are unlimited.",
  },
  {
    value: "import",
    question: "Can I import existing documents?",
    answer:
      "Yes. Import DOCX files, extract editable structure from PDFs, or drop in Markdown, code, and images. Underleaf turns supported content into editable blocks so you can keep working instead of starting over.",
  },
  {
    value: "agents",
    question: "How do I connect Claude Code or Codex?",
    answer:
      "Install the Underleaf CLI and run underleaf connect claude or underleaf connect codex. That registers the MCP server (and a skill for Claude Code) so your agent can create, edit, check and render documents. Agents write a compact Markdown dialect that maps to Underleaf blocks, so there is no LaTeX to debug.",
  },
  {
    value: "local",
    question: "Do I need an account to use the CLI?",
    answer:
      "No. The CLI works on local files offline: editing, version history, checks, and PDF, PNG, HTML and Markdown rendering all run on your machine. Sign in when you want cloud documents, live co-editing with others, or DOCX export. Local files and cloud documents stay separate, and push and pull copy between them.",
  },
  {
    value: "collab",
    question: "Can I write with teammates?",
    answer:
      "Yes. Cloud documents support live co-editing, and agent writes appear in the open editor as they happen. Every document keeps a version history you can browse and restore.",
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
