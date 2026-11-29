import {
  ChartLineIcon,
  CodeIcon,
  FunctionIcon,
  ImageIcon,
  ListBulletsIcon,
  QuotesIcon,
  TableIcon,
  TextAlignCenterIcon,
  TextAlignJustifyIcon,
  TextAlignLeftIcon,
  TextBIcon,
  TextHOneIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextTIcon,
  TextUnderlineIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react"
import { useEffect, useState, type ReactNode, type RefObject } from "react"

// The side panel's other tabs for the landing hero, once a visitor takes over
// the demo. Each is a small, working stand-in for the real tab: Style and Page
// restyle the page in the demo, Format runs on the selection, Info counts the
// page as it stands.

export const TABS = ["Agent", "Insert", "Format", "Style", "Page", "Info"] as const
export type Tab = (typeof TABS)[number]

export type Look = { style: "paper" | "report" | "classic"; columns: 1 | 2; paper: "A4" | "Letter"; align: "left" | "justify" }

export const DEFAULT_LOOK: Look = { style: "paper", columns: 1, paper: "A4", align: "left" }

const STYLES: Array<{ id: Look["style"]; name: string; note: string; font: string }> = [
  { id: "paper", name: "Paper", note: "Source Serif headings", font: '"Source Serif 4 Variable", Georgia, serif' },
  { id: "report", name: "Report", note: "Inter throughout", font: '"Inter Variable", "Inter", system-ui, sans-serif' },
  { id: "classic", name: "Classic", note: "EB Garamond", font: '"EB Garamond Variable", "EB Garamond", Georgia, serif' },
]

const BLOCKS: Array<[string, ReactNode]> = [
  ["Text", <TextTIcon key="t" className="size-4" />],
  ["Heading", <TextHOneIcon key="h" className="size-4" />],
  ["List", <ListBulletsIcon key="l" className="size-4" />],
  ["Image", <ImageIcon key="i" className="size-4" />],
  ["Table", <TableIcon key="ta" className="size-4" />],
  ["Chart", <ChartLineIcon key="c" className="size-4" />],
  ["Math", <FunctionIcon key="m" className="size-4" />],
  ["Code", <CodeIcon key="co" className="size-4" />],
  ["Quote", <QuotesIcon key="q" className="size-4" />],
  ["Diagram", <TreeStructureIcon key="d" className="size-4" />],
]

function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: Array<[T, ReactNode]>; onChange: (value: T) => void }) {
  return (
    <div className="uh-seg">
      {options.map(([option, label]) => (
        <button key={String(option)} type="button" data-on={option === value || undefined} onClick={() => onChange(option)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="uh-row">
      <span>{label}</span>
      {children}
    </div>
  )
}

/** Runs a formatting command on the page's selection without taking focus from it. */
export function command(name: string) {
  return {
    onMouseDown: (event: { preventDefault: () => void }) => {
      event.preventDefault()
      document.execCommand(name)
    },
  }
}

function Info({ docRef }: { docRef: RefObject<HTMLElement | null> }) {
  const [text, setText] = useState("")
  useEffect(() => setText(docRef.current?.innerText ?? ""), [docRef])
  const words = text.split(/\s+/).filter(Boolean).length
  return (
    <div className="uh-pane">
      <Row label="Words"><b>{words}</b></Row>
      <Row label="Characters"><b>{text.replace(/\s/g, "").length}</b></Row>
      <Row label="Reading time"><b>{Math.max(1, Math.round(words / 230))} min</b></Row>
      <Row label="Pages"><b>1</b></Row>
      <Row label="Saved"><b>Just now</b></Row>
    </div>
  )
}

export function TabPanel({ tab, look, onLook, docRef }: { tab: Exclude<Tab, "Agent">; look: Look; onLook: (look: Look) => void; docRef: RefObject<HTMLElement | null> }) {
  if (tab === "Insert") {
    return (
      <div className="uh-pane">
        <div className="uh-grid">
          {BLOCKS.map(([name, icon]) => (
            <button key={name} type="button" className="uh-tile">
              {icon}
              <span>{name}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (tab === "Format") {
    return (
      <div className="uh-pane">
        <p className="uh-hint">Select text on the page, then:</p>
        <div className="uh-tools">
          <button type="button" aria-label="Bold" {...command("bold")}><TextBIcon className="size-4" /></button>
          <button type="button" aria-label="Italic" {...command("italic")}><TextItalicIcon className="size-4" /></button>
          <button type="button" aria-label="Underline" {...command("underline")}><TextUnderlineIcon className="size-4" /></button>
          <button type="button" aria-label="Strikethrough" {...command("strikeThrough")}><TextStrikethroughIcon className="size-4" /></button>
        </div>
        <Row label="Align">
          <Segmented
            value={look.align}
            options={[["left", <TextAlignLeftIcon key="l" className="size-3.5" />], ["justify", <TextAlignJustifyIcon key="j" className="size-3.5" />]]}
            onChange={(align) => onLook({ ...look, align })}
          />
        </Row>
        <Row label="Center">
          <button type="button" className="uh-chip" {...command("justifyCenter")}><TextAlignCenterIcon className="size-3.5" /></button>
        </Row>
      </div>
    )
  }
  if (tab === "Style") {
    return (
      <div className="uh-pane">
        {STYLES.map((style) => (
          <button key={style.id} type="button" className="uh-style" data-on={look.style === style.id || undefined} onClick={() => onLook({ ...look, style: style.id })}>
            <span className="uh-style-aa" style={{ fontFamily: style.font }}>Aa</span>
            <span>
              <b>{style.name}</b>
              <small>{style.note}</small>
            </span>
          </button>
        ))}
      </div>
    )
  }
  if (tab === "Page") {
    return (
      <div className="uh-pane">
        <Row label="Paper">
          <Segmented value={look.paper} options={[["A4", "A4"], ["Letter", "Letter"]]} onChange={(paper) => onLook({ ...look, paper })} />
        </Row>
        <Row label="Columns">
          <Segmented value={look.columns} options={[[1, "One"], [2, "Two"]]} onChange={(columns) => onLook({ ...look, columns })} />
        </Row>
        <Row label="Margins"><b>2.5 cm</b></Row>
        <Row label="Numbering"><b>1, 2, 3</b></Row>
      </div>
    )
  }
  return <Info docRef={docRef} />
}

export function lookFont(look: Look) {
  return STYLES.find((style) => style.id === look.style)!.font
}
