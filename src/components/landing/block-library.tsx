import { OtherPages, PrintedPaper } from "@/components/landing/printed-paper"
import { Reveal } from "@/components/landing/motion"
import { SectionTitle } from "@/components/landing/landing-card"
import { TemplatePage, type TemplateVariant } from "@/components/landing/template-page"
import { cn } from "@/lib/utils"

const STARTER_TEMPLATES: ReadonlyArray<{ variant: TemplateVariant; name: string; tilt: string }> = [
  { variant: "paper", name: "Paper with math", tilt: "-rotate-3 translate-y-1" },
  { variant: "report", name: "Report", tilt: "z-10" },
  { variant: "letter", name: "Letter", tilt: "rotate-3 translate-y-1" },
]

const BLOCK_TYPES_SHOWCASE = [
  { id: "cover", title: "Cover Pages", description: "Centered, minimal or academic cover layouts with authors, dates and institution details." },
  { id: "front-matter", title: "Front Matter", description: "Title, authors, affiliations, abstract and keywords." },
  { id: "timeline", title: "Timelines", description: "Dated milestones in order, on an accent line." },
  { id: "signatures", title: "Signatures", description: "Signature lines for one or more signers, side by side or stacked." },
  { id: "section", title: "Rich Text & Sections", description: "Headings, formatting and shortcuts as you type." },
  { id: "math", title: "Math & Equations", description: "Inline and numbered equations that look like they came out of a journal." },
  { id: "references", title: "Cross-references", description: "Point to any figure, table or equation and the number stays right as things move." },
  { id: "citations", title: "Citations & Bibliography", description: "Cite from your library and switch between ten citation styles in a click." },
  { id: "chart", title: "Charts", description: "Charts built from a visual data table, with colors and value labels." },
  { id: "table", title: "Data Tables", description: "Structured tables with headers, cell alignment and captions." },
  { id: "image", title: "Figures & Images", description: "Upload, crop, size and caption images as numbered figures." },
  { id: "drawing", title: "Drawings", description: "Freehand drawings that render as figures in the PDF." },
  { id: "mermaid", title: "Diagrams", description: "Describe a flowchart and get a clean diagram." },
  { id: "code", title: "Code", description: "Syntax highlighting for many languages, with optional line numbers." },
  { id: "terminal", title: "Terminal", description: "Real command output in a terminal window, colored and captioned." },
  { id: "callout", title: "Callouts", description: "Info, warning, tip, note, success and error banners." },
  { id: "blockquote", title: "Blockquotes", description: "Quotes with an author citation." },
  { id: "lists", title: "Lists", description: "Bullet, numbered, task and nested lists with custom start numbers." },
  { id: "footnotes", title: "Footnotes", description: "Numbered footnotes with rich definitions." },
  { id: "toc", title: "Table of Contents", description: "An outline generated from your headings." },
  { id: "dividers", title: "Dividers & Page Breaks", description: "Control document flow with spacers, dividers and explicit page breaks." },
]

/**
 * A printed paper whose blocks are named in its margins, a cover and a
 * one-page brief beside it, and the full list of blocks set as one line of
 * text, like the index at the back of a book.
 */
export function BlockLibrary() {
  return (
    <section id="blocks" className="w-full scroll-mt-28">
      <SectionTitle title="Blocks for reports, briefs, and papers.">
        Tables, charts, diagrams, timelines, equations, and citations, all ready for print.
      </SectionTitle>
      <div className="mt-10 rounded-[24px] bg-white px-4 py-10 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:mt-14 md:px-10 md:py-16">
        <div className="mx-auto max-w-5xl">
          <PrintedPaper />
          <OtherPages />
        </div>

      <Reveal as="p" className="mx-auto mt-14 max-w-3xl text-center text-[15px] leading-[2.1] text-muted-foreground text-balance">
        <span className="mb-2 block text-xs font-semibold text-foreground/70">Block library</span>
        {BLOCK_TYPES_SHOWCASE.map((block, index) => (
          <span key={block.id} title={block.description}>
            <span className="whitespace-nowrap text-foreground/80">{block.title}</span>
            {index < BLOCK_TYPES_SHOWCASE.length - 1 && <span className="mx-2 text-foreground/25" aria-hidden>·</span>}{" "}
          </span>
        ))}
      </Reveal>

      <Reveal id="templates" className="mx-auto mt-12 flex max-w-3xl scroll-mt-28 flex-col items-center justify-between gap-6 border-t border-[rgb(15_15_25/0.08)] pt-10 text-center sm:flex-row sm:text-left">
        <div className="max-w-sm">
          <p className="text-xs font-semibold text-foreground/70">Templates</p>
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground text-pretty">
            Start from a template like a paper, report or letter, or begin on a blank page. More in the app.
          </p>
        </div>
        <div className="flex shrink-0 items-center -space-x-4 px-2" aria-hidden>
          {STARTER_TEMPLATES.map((template) => (
            <div key={template.variant} className={cn("h-[116px] w-[88px] overflow-hidden rounded-[4px] bg-white shadow-[0_2px_10px_rgb(15_15_25/0.12)] ring-1 ring-black/5 transition-transform duration-300 hover:z-20 hover:-translate-y-1", template.tilt)}>
              <div className="w-[260px] origin-top-left scale-[0.338]">
                <TemplatePage variant={template.variant} />
              </div>
            </div>
          ))}
        </div>
      </Reveal>
      </div>
    </section>
  )
}
