import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react"
import { BookmarkSimpleIcon, CaretDownIcon, CaretUpDownIcon, CheckIcon } from "@underleaf/document-export/product-icons"
import { AgentProviderMark } from "@/components/detent/components/prompt-tray/ProviderMarks"
import { Bar } from "@/vendor/stageshow/kit/window"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Chart } from "@/vendor/stageshow/kit/chart"
import { NOISE, PARAGRAPH, type S } from "./hero-demo-script"

export const TABS = ["Chipi", "Format", "History"] as const
export type Tab = (typeof TABS)[number]

export const FONT_OPTIONS = [
  { id: "source-serif-4", name: "Source Serif 4", stack: '"Source Serif 4", ui-serif, Georgia, serif' },
  { id: "lora", name: "Lora", stack: '"Lora", Georgia, serif' },
  { id: "eb-garamond", name: "EB Garamond", stack: '"EB Garamond", Georgia, serif' },
  { id: "inter", name: "Inter", stack: '"Inter", system-ui, sans-serif' },
  { id: "source-sans-3", name: "Source Sans 3", stack: '"Source Sans 3", system-ui, sans-serif' },
  { id: "ibm-plex-sans", name: "IBM Plex Sans", stack: '"IBM Plex Sans", system-ui, sans-serif' },
] as const
export type FontId = (typeof FONT_OPTIONS)[number]["id"]

export const SURFACES = {
  white: { label: "White", dark: false, bg: "#ffffff", ink: "#1b1b1b", muted: "#5c5f66", rule: "#d7d8db" },
  ivory: { label: "Ivory", dark: false, bg: "#fbf8f1", ink: "#24211c", muted: "#6b6457", rule: "#e2dacb" },
  mist: { label: "Mist", dark: false, bg: "#f6f8fa", ink: "#1c2128", muted: "#57606a", rule: "#d0d7de" },
  slate: { label: "Slate", dark: true, bg: "#1f2530", ink: "#e7eaf0", muted: "#a5aebd", rule: "#3a4253" },
  midnight: { label: "Midnight", dark: true, bg: "#0f172a", ink: "#e2e8f0", muted: "#94a3b8", rule: "#2c3a52" },
  charcoal: { label: "Charcoal", dark: true, bg: "#18181b", ink: "#ececee", muted: "#a1a1aa", rule: "#3a3a40" },
} as const
export type SurfaceId = keyof typeof SURFACES

export const ACCENTS = [
  ["#1d4ed8", "Blue"],
  ["#4f46e5", "Indigo"],
  ["#0f766e", "Teal"],
  ["#059669", "Green"],
  ["#be123c", "Rose"],
  ["#9a3412", "Rust"],
  ["#3f3f46", "Graphite"],
] as const

const PAPER_SIZES = {
  a4: { label: "A4", width: 446 },
  "us-letter": { label: "US Letter", width: 458 },
  b5: { label: "B5", width: 374 },
  a5: { label: "A5", width: 314 },
} as const
export type PaperId = keyof typeof PAPER_SIZES

export type Look = {
  font: FontId
  accent: string
  surface: SurfaceId
  paper: PaperId
  margin: "compact" | "normal" | "wide"
  numbering: boolean
  justify: boolean
}

export const DEFAULT_LOOK: Look = {
  font: "source-serif-4",
  accent: "#9a3412",
  surface: "white",
  paper: "a4",
  margin: "normal",
  numbering: true,
  justify: false,
}

export function documentStyle(look: Look): CSSProperties {
  const surface = SURFACES[look.surface]
  const font = FONT_OPTIONS.find((item) => item.id === look.font)!.stack
  const accent = surface.dark ? `color-mix(in oklab, ${look.accent} 58%, white)` : look.accent
  return {
    "--uh-font": font,
    "--uh-sheet-w": `${PAPER_SIZES[look.paper].width}px`,
    "--uh-page-bg": surface.bg,
    "--uh-page-ink": surface.ink,
    "--uh-page-muted": surface.muted,
    "--uh-page-rule": surface.rule,
    "--uh-accent": accent,
    "--ss-accent": accent,
    "--ss-surface": surface.bg,
  } as CSSProperties
}

export type VersionId = "results" | "before" | "draft"
export type VersionItem = {
  id: VersionId
  name: string
  group: "Today" | "Yesterday"
  time: string
  when: string
  author?: string
  named?: boolean
  snapshot: "results" | "before"
}

export const VERSIONS: readonly VersionItem[] = [
  { id: "results", name: "Added Results section", group: "Today", time: "2:14 PM", when: "Today, 2:14 PM", author: "Chipi", snapshot: "results" },
  { id: "before", name: "Before Results", group: "Today", time: "1:48 PM", when: "Today, 1:48 PM", named: true, snapshot: "before" },
  { id: "draft", name: "First draft", group: "Yesterday", time: "4:32 PM", when: "Yesterday, 4:32 PM", author: "You", snapshot: "before" },
]

export function versionById(id: VersionId | null): VersionItem | undefined {
  return id === null ? undefined : VERSIONS.find((item) => item.id === id)
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return (
    <div className="uh-seg" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} type="button" role="radio" aria-checked={option === value} data-on={option === value || undefined} onClick={() => onChange(option)}>
          {text}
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

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Row label={label}>
      <button type="button" role="switch" aria-label={label} aria-checked={checked} className="uh-switch" data-on={checked || undefined} onClick={() => onChange(!checked)}>
        <i />
      </button>
    </Row>
  )
}

function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void }) {
  return (
    <span className="uh-select">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
      <CaretDownIcon className="size-3" />
    </span>
  )
}

export function FormatPane({ look, onLook }: { look: Look; onLook: (look: Look) => void }) {
  const set = <K extends keyof Look>(key: K, value: Look[K]) => onLook({ ...look, [key]: value })
  return (
    <div className="uh-pane">
      <div className="uh-section-card">
        <Row label="Font">
          <SelectField label="Font" value={look.font} options={FONT_OPTIONS.map((item) => [item.id, item.name] as const)} onChange={(value) => set("font", value)} />
        </Row>
        <Row label="Page">
          <SelectField label="Page color" value={look.surface} options={Object.entries(SURFACES).map(([id, s]) => [id as SurfaceId, s.label] as const)} onChange={(value) => set("surface", value)} />
        </Row>
        <Row label="Accent">
          <div className="uh-swatches" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map(([color, name]) => (
              <button key={color} type="button" role="radio" aria-label={name} title={name} aria-checked={look.accent === color} data-on={look.accent === color || undefined} style={{ backgroundColor: color }} onClick={() => set("accent", color)} />
            ))}
          </div>
        </Row>
      </div>
      <div className="uh-section-card">
        <Row label="Paper">
          <SelectField label="Paper size" value={look.paper} options={Object.entries(PAPER_SIZES).map(([id, p]) => [id as PaperId, p.label] as const)} onChange={(value) => set("paper", value)} />
        </Row>
        <div className="uh-field">
          <span>Margins</span>
          <Segmented label="Margins" value={look.margin} options={[["compact", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]]} onChange={(value) => set("margin", value)} />
        </div>
        <Toggle label="Numbering" checked={look.numbering} onChange={(value) => set("numbering", value)} />
        <Toggle label="Justify text" checked={look.justify} onChange={(value) => set("justify", value)} />
      </div>
    </div>
  )
}

export function HistoryPane({ selected, live, onSelect }: { selected: VersionId | null; live: boolean; onSelect: (id: VersionId | null) => void }) {
  const today = VERSIONS.filter((item) => item.group === "Today")
  const yesterday = VERSIONS.filter((item) => item.group === "Yesterday")
  return (
    <div className="uh-history">
      <nav aria-label="Saved versions">
        <section aria-label="Today">
          <h4>Today</h4>
          <ul>
            <li>
              <button type="button" aria-pressed={selected === null} data-on={selected === null || undefined} disabled={!live} onClick={() => onSelect(null)}>
                <span className="uh-history-name">Now</span>
                <span className="uh-history-time">Current document</span>
              </button>
            </li>
            {today.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={selected === item.id} data-on={selected === item.id || undefined} disabled={!live} onClick={() => onSelect(item.id)}>
                  <span className="uh-history-name">
                    {item.named && <BookmarkSimpleIcon className="size-3" />}
                    {item.name}
                  </span>
                  <span className="uh-history-time">{item.time}{item.author ? ` · ${item.author}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Yesterday">
          <h4>Yesterday</h4>
          <ul>
            {yesterday.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={selected === item.id} data-on={selected === item.id || undefined} disabled={!live} onClick={() => onSelect(item.id)}>
                  <span className="uh-history-name">{item.name}</span>
                  <span className="uh-history-time">{item.time}{item.author ? ` · ${item.author}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </nav>
    </div>
  )
}

export function useDemoCommands(doc?: RefObject<HTMLDivElement | null>) {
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
  const apply = (name: string, value?: string) => execute(name, value, range.current, doc)
  const run = (name: string, value?: string) => ({
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => apply(name, value),
  })
  return { selected, run, apply }
}

function execute(name: string, value: string | undefined, saved: Range | null, doc?: RefObject<HTMLDivElement | null>) {
  const root = doc?.current
  if (!root) return
  if (saved && root.contains(saved.commonAncestorContainer)) {
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(saved)
  } else {
    root.querySelector<HTMLElement>("[contenteditable=true]")?.focus()
  }
  if (root.contains(window.getSelection()?.anchorNode ?? null)) document.execCommand(name, false, value)
}

const AGENTS = [
  { id: "claude", name: "Claude", label: "Sonnet 5.5 · High" },
  { id: "codex", name: "Codex", label: "GPT-5 · High" },
  { id: "antigravity", name: "Antigravity", label: "Antigravity" },
  { id: "opencode", name: "OpenCode", label: "OpenCode" },
] as const

const OUTLINE_ITEMS = [
  { id: "intro", label: "Introduction", target: "title" },
  { id: "method", label: "Method", target: "method" },
  { id: "results", label: "Results", target: "results", isNew: true },
  { id: "chart", label: "Chart: Comparisons per key", target: "figure", child: true, isNew: true },
  { id: "references", label: "References", target: "tail" },
] as const

const barStyle = { background: "var(--uh-page-rule)" }

export function AgentPicker() {
  const [selected, setSelected] = useState<(typeof AGENTS)[number]["id"]>("claude")
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false) }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", esc)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", esc)
    }
  }, [open])
  const agent = AGENTS.find((item) => item.id === selected)!
  return (
    <div ref={ref} className="uh-picker-wrap">
      <button type="button" className="uh-picker" aria-label="Model and thinking" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <AgentProviderMark agent={agent.id} className="size-3.5 shrink-0 opacity-75" />
        <span>{agent.label}</span>
        <CaretUpDownIcon className="size-3 shrink-0 opacity-70" />
      </button>
      {open && (
        <div className="uh-menu uh-picker-menu" role="menu" aria-label="Model and thinking">
          {AGENTS.map((item) => (
            <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === selected} className="uh-menu-item" data-on={item.id === selected || undefined} onClick={() => { setSelected(item.id); setOpen(false) }}>
              <AgentProviderMark agent={item.id} className="size-3.5 shrink-0" />
              <span className="uh-menu-item-text">
                <b>{item.name}</b>
                {item.name !== item.label && <small>{item.label}</small>}
              </span>
              {item.id === selected && <CheckIcon className="uh-menu-check size-3.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Outline({ section, onJump }: { section: boolean; onJump: (target: string) => void }) {
  const [active, setActive] = useState("method")
  useEffect(() => {
    if (!section && (active === "results" || active === "chart")) setActive("method")
  }, [section, active])
  return (
    <div className="uh-outline">
      {OUTLINE_ITEMS.map((item) => {
        const isNew = "isNew" in item && item.isNew
        const child = "child" in item && item.child
        const unavailable = Boolean(isNew && !section)
        return (
          <button
            key={item.id}
            type="button"
            className="uh-outline-row"
            data-active={active === item.id || undefined}
            data-child={child || undefined}
            data-new={isNew || undefined}
            data-on={isNew ? section || undefined : true}
            aria-current={active === item.id ? "location" : undefined}
            disabled={unavailable}
            onClick={() => { if (!unavailable) { setActive(item.id); onJump(item.target) } }}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

export function Paper({ s, compact, look, editable, docRef }: { s: S; compact: boolean; look: Look; editable: boolean; docRef?: RefObject<HTMLDivElement | null> }) {
  const edit = editable ? { contentEditable: true, suppressContentEditableWarning: true, spellCheck: false, "data-editable": true } : { "data-editable": true }
  return (
    <div
      ref={docRef}
      className="uh-doc"
      data-margin={look.margin}
      data-numbering={look.numbering ? "on" : "off"}
      data-justify={look.justify ? "on" : "off"}
      data-dark-paper={SURFACES[look.surface].dark ? "" : undefined}
      style={documentStyle(look)}
    >
      <div className="uh-title" data-anchor="title" {...edit}>Sorting under noise</div>
      {!compact && <div className="uh-authors" {...edit}>M. Okafor · J. Lindqvist</div>}
      <div className="uh-h" data-anchor="method" {...edit}><span className="uh-h-num">2</span>Method</div>
      <p className="uh-p" {...edit}>
        We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>. Repeating each comparison drives the error toward zero.
      </p>
      <div className="uh-lines">
        <Bar w="94%" h={6} r={3} tone={2} style={barStyle} />
        <Bar w="58%" h={6} r={3} tone={2} style={barStyle} />
      </div>
      <Collapse open={s.section} reveal="drop" className="uh-collapse">
        <div className="uh-results" data-fresh={s.section && !s.reply ? true : undefined} data-anchor="results">
          <div className="uh-h"><span className="uh-h-num">3</span>Results</div>
          <Stream className="uh-p uh-stream" text={PARAGRAPH} count={s.words} />
          <figure className="uh-figure" data-anchor="figure">
            <Chart data={NOISE} width={compact ? 250 : 300} height={compact ? 56 : 70} show={s.chart} />
            <figcaption><b>Figure 2.</b> Comparisons per key as noise grows.</figcaption>
          </figure>
        </div>
      </Collapse>
      <div className="uh-tail" data-anchor="tail">
        <Bar w="90%" h={6} r={3} tone={2} style={barStyle} />
        <Bar w="74%" h={6} r={3} tone={2} style={barStyle} />
        <Bar w="82%" h={6} r={3} tone={2} style={barStyle} />
      </div>
    </div>
  )
}
