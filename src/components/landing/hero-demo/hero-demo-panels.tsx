import type { ReactNode } from "react"

// The two permanent tabs in the interactive editor demo.
export const TABS = ["Agent", "Document"] as const
export type Tab = (typeof TABS)[number]

export type Look = { style: "paper" | "report" | "classic"; columns: 1 | 2; paper: "A4" | "Letter"; align: "left" | "justify" }

export const DEFAULT_LOOK: Look = { style: "paper", columns: 1, paper: "A4", align: "left" }

const TYPEFACES: Array<{ id: Look["style"]; name: string; font: string }> = [
  { id: "paper", name: "Source Serif", font: '"Source Serif 4 Variable", Georgia, serif' },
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

/** Runs a formatting command on the page's selection without taking focus from it. */
export function command(name: string) {
  return {
    onMouseDown: (event: { preventDefault: () => void }) => {
      event.preventDefault()
      document.execCommand(name)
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
