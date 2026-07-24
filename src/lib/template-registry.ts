import type { TemplateDefinition } from "@/types/template"
import type { Block } from "@/types/block"
import { getDefaultBlockName, getDefaultData } from "@/types/block"

const BUILT_IN_TEMPLATES: TemplateDefinition[] = [
  {
    id: "blank",
    name: "Blank Document",
    description: "Start from scratch with an empty document.",
    category: "blank",
    icon: "file-text",
    initialBlocks: [],
    pdfDefaults: {
      margin: "normal",
      paperSize: "a4",
      accentColor: "",
    },
    styleDefaults: {},
  },
  {
    id: "academic-report",
    name: "Academic Report",
    description: "Formal report with cover page, table of contents, and section headings.",
    category: "academic",
    icon: "book",
    initialBlocks: [
      { type: "cover", overrides: { title: "Report Title", author: "", subject: "", date: "", college: "", registrationNumber: "", variant: "academic" } },
      { type: "toc" },
      { type: "section", name: "Introduction", overrides: { heading: "Introduction", content: "Write your introduction here…", level: 1 } },
      { type: "section", name: "Methodology", overrides: { heading: "Methodology", content: "Describe your methodology here…", level: 1 } },
      { type: "section", name: "Results", overrides: { heading: "Results", content: "Present your results here…", level: 1 } },
      { type: "section", name: "Conclusion", overrides: { heading: "Conclusion", content: "Summarize your findings here…", level: 1 } },
    ],
    pdfDefaults: {
      margin: "normal",
      paperSize: "a4",
      pageNumbers: true,
    },
    styleDefaults: {
      cover: "academic",
      section: "plain",
    },
  },
  {
    id: "technical-doc",
    name: "Technical Documentation",
    description: "Documentation-style layout with code blocks, callouts, and definitions.",
    category: "technical",
    icon: "code",
    initialBlocks: [
      { type: "cover", overrides: { title: "Technical Document", variant: "minimal" } },
      { type: "toc" },
      { type: "section", name: "Overview", overrides: { heading: "Overview", content: "Brief overview of the system…", level: 1 } },
      { type: "section", name: "Installation", overrides: { heading: "Installation", content: "Step-by-step installation guide.", level: 1 } },
      { type: "code", overrides: { language: "bash", code: "# installation commands\n" } },
      { type: "section", name: "API Reference", overrides: { heading: "API Reference", content: "Describe the API endpoints.", level: 1 } },
      { type: "code", overrides: { language: "typescript", code: "// example code\n", variant: "terminal" } },
      { type: "callout", overrides: { content: "**Note:** Remember to configure your environment variables.", variant: "note" } },
      { type: "definition", overrides: { term: "Term", definition: "Definition goes here.", variant: "card" } },
    ],
    pdfDefaults: {
      margin: "normal",
      paperSize: "a4",
      syntaxHighlighting: true,
    },
    styleDefaults: {
      cover: "minimal",
      code: "terminal",
      callout: "note",
      definition: "card",
    },
  },
  {
    id: "simple-essay",
    name: "Simple Essay",
    description: "Clean, minimal layout for essays and short-form writing.",
    category: "academic",
    icon: "note-pencil",
    initialBlocks: [
      { type: "cover", overrides: { title: "Essay Title", variant: "minimal" } },
      { type: "section", name: "Body", overrides: { heading: "", content: "Write your essay here…", level: 1 } },
    ],
    pdfDefaults: {
      margin: "normal",
      paperSize: "a4",
      header: false,
      footer: false,
    },
    styleDefaults: {
      cover: "minimal",
      section: "plain",
    },
  },
  {
    id: "lab-report",
    name: "Lab Report",
    description: "Structured lab report with problem statements, tables, and sections.",
    category: "academic",
    icon: "flask",
    initialBlocks: [
      { type: "cover", overrides: { title: "Lab Report", variant: "academic" } },
      { type: "section", name: "Objective", overrides: { heading: "Objective", content: "State the objective of the experiment.", level: 1 } },
      { type: "section", name: "Materials", overrides: { heading: "Materials", content: "List materials used.", level: 1 } },
      { type: "section", name: "Procedure", overrides: { heading: "Procedure", content: "Describe the experimental procedure.", level: 1 } },
      { type: "table", overrides: { caption: "Experimental results", headers: ["Trial", "Value 1", "Value 2"], rows: [["1", "", ""], ["2", "", ""], ["3", "", ""]], variant: "default" } },
      { type: "barchart", overrides: { title: "Results", labels: ["A", "B", "C"], datasets: [{ label: "Series 1", data: [0, 0, 0] }], caption: "Chart of results" } },
      { type: "section", name: "Conclusion", overrides: { heading: "Conclusion", content: "Summarize findings.", level: 1 } },
    ],
    pdfDefaults: {
      margin: "normal",
      paperSize: "a4",
      figureLabels: true,
      tableLabels: true,
    },
    styleDefaults: {
      cover: "academic",
      section: "plain",
      table: "default",
    },
  },
]

export function getTemplate(id: string): TemplateDefinition {
  const builtIn = BUILT_IN_TEMPLATES.find(t => t.id === id)
  if (builtIn) return builtIn
  return BUILT_IN_TEMPLATES[0]
}

export function getBuiltInTemplates(): TemplateDefinition[] {
  return [...BUILT_IN_TEMPLATES]
}

export function getAllTemplates(customTemplates?: TemplateDefinition[]): TemplateDefinition[] {
  const all = [...BUILT_IN_TEMPLATES]
  if (customTemplates) {
    const existingIds = new Set(all.map(t => t.id))
    for (const ct of customTemplates) {
      if (!existingIds.has(ct.id)) {
        all.push(ct)
        existingIds.add(ct.id)
      }
    }
  }
  return all
}

export function createDefaultBlocks(templateOrId: TemplateDefinition | string): Block[] {
  const def = typeof templateOrId === "string" ? getTemplate(templateOrId) : templateOrId
  return def.initialBlocks.map(ib => ({
    id: crypto.randomUUID(),
    type: ib.type,
    name: ib.name ?? getDefaultBlockName(ib.type),
    data: ib.overrides ? { ...getDefaultData(ib.type), ...ib.overrides } : getDefaultData(ib.type),
  }))
}
