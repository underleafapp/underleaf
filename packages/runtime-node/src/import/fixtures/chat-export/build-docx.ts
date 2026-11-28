/**
 * SYNTHETIC FIXTURE BUILDER. We have no real Claude Docs .docx export, so this
 * builds a Word file with the same kinds of content (Word heading styles, a
 * table, monospaced code paragraphs, an embedded image, native Word equations,
 * multilevel numbered and bulleted lists, a Quote paragraph, a hyperlink, a
 * footnote) using the `docx` library already in the repo.
 *
 * Regenerate the checked-in file with:
 *   bun packages/runtime-node/src/import/fixtures/chat-export/build-docx.ts
 */
import { writeFileSync } from "node:fs"
import {
  AlignmentType, Document, ExternalHyperlink, FootnoteReferenceRun, HeadingLevel, ImageRun, LevelFormat, Math as DocxMath,
  MathFraction, MathRun, MathSubScript, MathSuperScript, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx"

const PNG_1X1 = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"))

const cell = (text: string, bold = false) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold })] })] })
const row = (cells: string[], bold = false) => new TableRow({ children: cells.map((c) => cell(c, bold)) })
const item = (text: string, reference: string, level: number) => new Paragraph({ text, numbering: { reference, level } })

export async function buildClaudeDocsDocx(): Promise<Uint8Array> {
  const doc = new Document({
    creator: "Synthetic fixture",
    title: "Quarterly Analysis of Search Algorithms",
    footnotes: { 1: { children: [new Paragraph({ children: [new TextRun("Knuth, "), new TextRun({ text: "The Art of Computer Programming", italics: true }), new TextRun(", vol. 3.")] })] } },
    styles: { paragraphStyles: [
      { id: "Quote", name: "Quote", basedOn: "Normal", run: { italics: true } },
      { id: "SourceCode", name: "Source Code", basedOn: "Normal", run: { font: "Courier New" } },
    ] },
    numbering: {
      config: [
        { reference: "steps", levels: [
          { level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START },
          { level: 1, format: LevelFormat.DECIMAL, text: "%2.", alignment: AlignmentType.START },
          { level: 2, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.START },
        ] },
      ],
    },
    sections: [{
      children: [
        new Paragraph({ text: "Quarterly Analysis of Search Algorithms", heading: HeadingLevel.TITLE }),
        new Paragraph({ text: "Overview", heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ children: [
          new TextRun("This note compares "), new TextRun({ text: "binary search", bold: true }), new TextRun(", "),
          new TextRun({ text: "linear search", italics: true }), new TextRun(". See the "),
          new ExternalHyperlink({ link: "https://en.wikipedia.org/wiki/Binary_search_algorithm", children: [new TextRun({ text: "Wikipedia article", style: "Hyperlink" })] }),
          new TextRun(" for background."), new FootnoteReferenceRun(1),
        ] }),
        new Paragraph({ children: [
          new TextRun("The cost is "),
          new DocxMath({ children: [new MathRun("O"), new MathRun("("), new MathRun("n"), new MathRun(")")] }),
          new TextRun(" for a scan."),
        ] }),
        new Paragraph({ children: [
          new DocxMath({ children: [
            new MathSuperScript({ children: [new MathRun("x")], superScript: [new MathRun("2")] }),
            new MathRun("="),
            new MathFraction({ numerator: [new MathRun("a")], denominator: [new MathSubScript({ children: [new MathRun("b")], subScript: [new MathRun("1")] })] }),
          ] }),
        ] }),
        new Paragraph({ text: "Results", heading: HeadingLevel.HEADING_1 }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [row(["Algorithm", "Complexity"], true), row(["Linear", "O(n)"]), row(["Binary", "O(log n)"])],
        }),
        new Paragraph({ text: "Code", heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ style: "SourceCode", children: [new TextRun("def binary_search(xs, target):")] }),
        new Paragraph({ style: "SourceCode", children: [new TextRun("    return -1")] }),
        // Claude Docs may instead set runs in a monospaced font with no style; that must work too.
        new Paragraph({ children: [new TextRun({ text: "print(binary_search([1, 2, 3], 2))", font: "Consolas" })] }),
        new Paragraph({ text: "Steps", heading: HeadingLevel.HEADING_1 }),
        item("Prepare the data", "steps", 0),
        item("Sort the array", "steps", 1),
        item("Keep the first occurrence", "steps", 2),
        item("Run the search", "steps", 0),
        new Paragraph({ style: "Quote", children: [new TextRun("Premature optimization is the root of all evil.")] }),
        new Paragraph({ children: [new ImageRun({ type: "png", data: PNG_1X1, transformation: { width: 40, height: 40 }, altText: { name: "pixel", description: "A pixel", title: "pixel" } })] }),
      ],
    }],
  })
  return Packer.toBuffer(doc).then((buffer) => new Uint8Array(buffer))
}

if (import.meta.main) {
  writeFileSync(new URL("./claude-docs-export.docx", import.meta.url), await buildClaudeDocsDocx())
}
