import {
  CalculatorIcon,
  CaretRightIcon,
  ChartBarHorizontalIcon,
  CodeSimpleIcon,
  ColumnsIcon,
  FileDashedIcon,
  ImageIcon,
  ListNumbersIcon,
  MinusIcon,
  NetworkIcon,
  PencilSimpleLineIcon,
  QuotesIcon,
  SigmaIcon,
  TableIcon,
  TextAlignLeftIcon,
  TextHFiveIcon,
  TextHFourIcon,
  TextHOneIcon,
  TextHSixIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  BriefcaseIcon,
  ExamIcon,
  GraduationCapIcon,
  IdentificationCardIcon,
  RocketLaunchIcon,
  type Icon,
} from "@phosphor-icons/react"

import {
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
  type DocumentNodeRecord,
} from "@/editor/document/node-utils"
import { resolveCalloutIcon } from "@/lib/callout-icons"
import { THEOREM_NAMES, theoremKindOf } from "@underleaf/document-core/theorem"
import { ENTRY_KIND_DEFINITIONS, entryDateRange, entryKindOf, entryTitle, entryText, type EntryKind } from "@underleaf/document-core/entry"

const ENTRY_ICONS: Record<EntryKind, Icon> = {
  experience: BriefcaseIcon,
  education: GraduationCapIcon,
  project: RocketLaunchIcon,
  contact: IdentificationCardIcon,
  problem: ExamIcon,
}

export interface BlockCardData {
  id: string
  index: number
  type: string
  name: string
  typeLabel: string
  icon: Icon
  description: string
  colorStyle: string
  badgeStyle?: string
  imageUrl?: string
  label?: string
  isDisabled?: boolean
}

type CardPresentation = Pick<BlockCardData, "name" | "typeLabel" | "icon" | "description" | "colorStyle" | "badgeStyle" | "imageUrl">
type CardBuilder = (node: DocumentNodeRecord, text: string) => CardPresentation

interface Palette {
  colorStyle: string
  badgeStyle: string
}

const PALETTES = {
  neutral: { colorStyle: "bg-neutral-500/15 text-neutral-600 dark:bg-neutral-500/25 dark:text-neutral-400 border border-neutral-500/25", badgeStyle: "bg-neutral-500/10 text-neutral-700 dark:bg-neutral-500/20 dark:text-neutral-300" },
  blue: { colorStyle: "bg-blue-500/15 text-blue-600 dark:bg-blue-500/25 dark:text-blue-400 border border-blue-500/25", badgeStyle: "bg-blue-500/10 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300" },
  indigo: { colorStyle: "bg-indigo-500/15 text-indigo-600 dark:bg-indigo-500/25 dark:text-indigo-400 border border-indigo-500/25", badgeStyle: "bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300" },
  violet: { colorStyle: "bg-violet-500/15 text-violet-600 dark:bg-violet-500/25 dark:text-violet-400 border border-violet-500/25", badgeStyle: "bg-violet-500/10 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300" },
  sky: { colorStyle: "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25", badgeStyle: "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300" },
  emerald: { colorStyle: "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/25 dark:text-emerald-400 border border-emerald-500/25", badgeStyle: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300" },
  cyan: { colorStyle: "bg-cyan-500/15 text-cyan-600 dark:bg-cyan-500/25 dark:text-cyan-400 border border-cyan-500/25", badgeStyle: "bg-cyan-500/10 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300" },
  amber: { colorStyle: "bg-amber-500/15 text-amber-600 dark:bg-amber-500/25 dark:text-amber-400 border border-amber-500/25", badgeStyle: "bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" },
  fuchsia: { colorStyle: "bg-fuchsia-500/15 text-fuchsia-600 dark:bg-fuchsia-500/25 dark:text-fuchsia-400 border border-fuchsia-500/25", badgeStyle: "bg-fuchsia-500/10 text-fuchsia-700 dark:bg-fuchsia-500/20 dark:text-fuchsia-300" },
  pink: { colorStyle: "bg-pink-500/15 text-pink-600 dark:bg-pink-500/25 dark:text-pink-400 border border-pink-500/25", badgeStyle: "bg-pink-500/10 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300" },
  orange: { colorStyle: "bg-orange-500/15 text-orange-600 dark:bg-orange-500/25 dark:text-orange-400 border border-orange-500/25", badgeStyle: "bg-orange-500/10 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300" },
  purple: { colorStyle: "bg-purple-500/15 text-purple-600 dark:bg-purple-500/25 dark:text-purple-400 border border-purple-500/25", badgeStyle: "bg-purple-500/10 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300" },
  teal: { colorStyle: "bg-teal-500/15 text-teal-600 dark:bg-teal-500/25 dark:text-teal-400 border border-teal-500/25", badgeStyle: "bg-teal-500/10 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300" },
  slate: { colorStyle: "bg-slate-500/15 text-slate-600 dark:bg-slate-500/25 dark:text-slate-400 border border-slate-500/25", badgeStyle: "bg-slate-500/10 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300" },
  rose: { colorStyle: "bg-rose-500/15 text-rose-600 dark:bg-rose-500/25 dark:text-rose-400 border border-rose-500/25", badgeStyle: "bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300" },
  zinc: { colorStyle: "bg-zinc-500/15 text-zinc-600 dark:bg-zinc-500/25 dark:text-zinc-400 border border-zinc-500/25", badgeStyle: "bg-zinc-500/10 text-zinc-700 dark:bg-zinc-500/20 dark:text-zinc-300" },
  red: { colorStyle: "bg-red-500/15 text-red-600 dark:bg-red-500/25 dark:text-red-400 border border-red-500/25", badgeStyle: "bg-red-500/10 text-red-700 dark:bg-red-500/20 dark:text-red-300" },
} as const satisfies Record<string, Palette>

type PaletteName = keyof typeof PALETTES

function palette(name: PaletteName): Palette {
  return PALETTES[name]
}

function card(
  name: string,
  typeLabel: string,
  icon: Icon,
  description: string,
  paletteName: PaletteName,
  imageUrl?: string,
): CardPresentation {
  return { name, typeLabel, icon, description, ...palette(paletteName), ...(imageUrl ? { imageUrl } : {}) }
}

function headingCard(level: 1 | 2 | 3 | 4 | 5 | 6, icon: Icon, paletteName: PaletteName): CardBuilder {
  return (_node, text) => {
    const name = `Heading ${level}`
    return card(name, `H${level}`, icon, text || name, paletteName)
  }
}

const codeCard: CardBuilder = (node, text) => {
  const language = firstNodeString(node, ["lang", "language"])
  return card(language ? `Code (${language})` : "Code Block", "CODE", CodeSimpleIcon, text || "Empty code block", "emerald")
}

const tableCard: CardBuilder = (node) => {
  const caption = firstNodeString(node, ["caption"])
  const rows = nodeChildren(node).length
  return card(caption ? `Table: ${caption}` : "Table", "TABLE", TableIcon, `${rows} row${rows === 1 ? "" : "s"} · Data table`, "cyan")
}

const equationCard: CardBuilder = (node, text) => card(
  "Equation",
  "MATH",
  CalculatorIcon,
  firstNodeString(node, ["texExpression", "equation"]) || text || "Mathematical formula",
  "fuchsia",
)

const chartCard: CardBuilder = (node) => {
  const title = firstNodeString(node, ["title", "caption"])
  return card(title ? `Chart: ${title}` : "Bar Chart", "CHART", ChartBarHorizontalIcon, title || "Visual chart", "orange")
}

const mediaCard: CardBuilder = (node) => {
  const caption = firstNodeString(node, ["caption", "name", "alt"])
  const url = firstNodeString(node, ["url", "src"])
  return card(caption ? `Image: ${caption}` : "Image", "IMAGE", ImageIcon, caption || "Image attachment", "sky", url)
}

const CARD_BUILDERS: Readonly<Record<string, CardBuilder>> = {
  h1: headingCard(1, TextHOneIcon, "blue"),
  h2: headingCard(2, TextHTwoIcon, "indigo"),
  h3: headingCard(3, TextHThreeIcon, "violet"),
  h4: headingCard(4, TextHFourIcon, "sky"),
  h5: headingCard(5, TextHFiveIcon, "sky"),
  h6: headingCard(6, TextHSixIcon, "sky"),
  heading: (_node, text) => card("Heading", "HEADING", TextHOneIcon, text || "Heading", "sky"),
  code_block: codeCard,
  code: codeCard,
  table: tableCard,
  callout: (node, text) => card("Callout", "CALLOUT", resolveCalloutIcon(node.icon), text || "Callout box", "amber"),
  theorem: (node, text) => {
    const name = THEOREM_NAMES[theoremKindOf(node)]
    const title = firstNodeString(node, ["title"])
    return card(title ? `${name}: ${title}` : name, name.toUpperCase(), SigmaIcon, text || `Empty ${name.toLowerCase()}`, "violet")
  },
  entry: (node) => {
    const kind = entryKindOf(node)
    const name = ENTRY_KIND_DEFINITIONS[kind].name
    const detail = kind === "problem" ? entryText(node, "question") : entryDateRange(node) || entryText(node, kind === "contact" ? "headline" : "organization")
    return card(entryTitle(node), name.toUpperCase(), ENTRY_ICONS[kind], detail.slice(0, 60) || `Empty ${name.toLowerCase()}`, "emerald")
  },
  math: equationCard,
  equation: equationCard,
  mermaid: (node) => {
    const caption = firstNodeString(node, ["caption"])
    const source = firstNodeString(node, ["source"])
    return card(caption ? `Diagram: ${caption}` : "Mermaid Diagram", "MERMAID", NetworkIcon, source ? source.slice(0, 50) : "Diagram flow", "pink")
  },
  chart: chartCard,
  barchart: chartCard,
  drawing: (node) => {
    const caption = firstNodeString(node, ["caption"])
    return card(caption ? `Drawing: ${caption}` : "Drawing", "DRAWING", PencilSimpleLineIcon, caption || "Freehand sketch", "purple")
  },
  blockquote: (_node, text) => card("Quote", "QUOTE", QuotesIcon, text || "Empty quote", "teal"),
  img: mediaCard,
  image: mediaCard,
  media_embed: mediaCard,
  toc: () => card("Table of Contents", "TOC", ListNumbersIcon, "Document outline", "slate"),
  column_group: () => card("Columns", "COLUMNS", ColumnsIcon, "Multi-column layout", "rose"),
  column: () => card("Columns", "COLUMNS", ColumnsIcon, "Multi-column layout", "rose"),
  hr: () => card("Divider", "DIVIDER", MinusIcon, "Horizontal separator", "zinc"),
  page_break: () => card("Page Break", "BREAK", FileDashedIcon, "Forces a new page in PDF", "red"),
  pagebreak: () => card("Page Break", "BREAK", FileDashedIcon, "Forces a new page in PDF", "red"),
  toggle: (_node, text) => card("Toggle", "TOGGLE", CaretRightIcon, text || "Collapsible section", "amber"),
}

const paragraphCard: CardBuilder = (_node, text) => card("Paragraph", "TEXT", TextAlignLeftIcon, text || "Empty paragraph", "neutral")

function truncateDescription(description: string): string {
  return description.length > 70 ? `${description.slice(0, 70)}…` : description
}

function blockCard(node: DocumentNodeRecord, index: number): BlockCardData {
  const type = nodeType(node, "p")
  const text = documentNodeText(node).trim()
  const label = typeof node.label === "string" && node.label.trim() ? node.label.trim() : undefined
  const builder = Object.hasOwn(CARD_BUILDERS, type) ? CARD_BUILDERS[type] : paragraphCard
  const presentation = builder(node, text)
  return {
    ...presentation,
    id: nodeId(node) ?? `block-${index}`,
    index,
    type,
    name: label ?? presentation.name,
    description: truncateDescription(presentation.description),
    ...(label ? { label } : {}),
    isDisabled: node.disabled === true,
  }
}

/** Extract structured metadata for every valid top-level editor block. */
export function extractBlockCards(nodes: unknown): BlockCardData[] {
  if (!Array.isArray(nodes)) return []
  return nodes.flatMap((node, index) => isNodeRecord(node) ? [blockCard(node, index)] : [])
}
