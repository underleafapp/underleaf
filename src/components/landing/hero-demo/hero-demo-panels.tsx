import { useEffect, useRef, useState, type ReactNode } from "react"

export const TABS = ["Chipi", "Format"] as const
export type Tab = (typeof TABS)[number]

export type Look = { style: "paper" | "report" | "classic"; columns: 1 | 2; paper: "A4" | "Letter"; align: "left" | "justify" }

export const DEFAULT_LOOK: Look = { style: "paper", columns: 1, paper: "A4", align: "left" }

const TYPEFACES: Array<{ id: Look["style"]; name: string; font: string }> = [
  { id: "paper", name: "Source Serif", font: 'var(--font-title)' },
  { id: "report", name: "Inter", font: '"Inter Variable", "Inter", system-ui, sans-serif' },
  { id: "classic", name: "Garamond", font: '"EB Garamond Variable", "EB Garamond", Georgia, serif' },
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

export function useDemoCommands(doc?: React.RefObject<HTMLDivElement | null>) {
  const [selected, setSelected] = useState(false)
  const range = useRef<Range | null>(null)
  useEffect(() => {
    if (!doc) return
    const update = () => {
      const selection = window.getSelection()
      if (!selection?.rangeCount || !doc.current?.contains(selection.anchorNode) || !doc.current.contains(selection.focusNode)) {
        if (!document.activeElement?.closest(".uh-dock")) {
          range.current = null
          setSelected(false)
        }
        return
      }
      range.current = selection.getRangeAt(0).cloneRange()
      setSelected(!selection.isCollapsed)
    }
    document.addEventListener("selectionchange", update)
    return () => document.removeEventListener("selectionchange", update)
  }, [doc])
  return { selected, run: (name: string) => command(name, range, doc) }
}

/** Runs a formatting command on the page's selection without taking focus from it. */
function command(name: string, range: React.RefObject<Range | null>, doc?: React.RefObject<HTMLDivElement | null>) {
  return {
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => {
      const root = doc?.current
      if (!root) return
      const saved = range.current
      if (saved && root.contains(saved.commonAncestorContainer)) {
        window.getSelection()?.removeAllRanges()
        window.getSelection()?.addRange(saved)
      } else {
        root.querySelector<HTMLElement>(".uh-p[contenteditable]")?.focus()
      }
      if (root.contains(window.getSelection()?.anchorNode ?? null)) document.execCommand(name)
    },
  }
}

export function TabPanel({ look, onLook }: { look: Look; onLook: (look: Look) => void }) {
  return (
    <div className="uh-pane">
      <Row label="Typeface">
        <Segmented
          value={look.style}
          options={TYPEFACES.map((face) => [face.id, <span key={face.id} style={{ fontFamily: face.font }}>{face.name}</span>])}
          onChange={(style) => onLook({ ...look, style })}
        />
      </Row>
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

export function lookFont(look: Look) {
  return TYPEFACES.find((face) => face.id === look.style)!.font
}
