/**
 * The onboarding tour: a short run of quests, each one a thing the person
 * does in the real editor (rename the document, write a line, make a word
 * bold, ...). A quest is done when a snapshot of the editor shows it, compared
 * with the snapshot taken when the quest began, so nothing the document
 * already held counts. Everything here is pure; the coach polls snapshots.
 */

import { modDisplay } from "@/lib/platform"

/** What the tour can see of the editor at one moment. */
export interface TourSnapshot {
  title: string
  /** Characters of text across the document. */
  textLength: number
  /** Characters of bold text: counting runs would miss a word bolded next to bold text, which merges into it. */
  boldCount: number
  headingCount: number
  /** Code blocks. */
  codeCount: number
  /** The document's publishing settings, serialized, to notice a new look. */
  publishingKey: string
  commandMenuOpen: boolean
  panelOpen: boolean
  panelTab: string
  exportOpen: boolean
  /** The Chipi tab's message box has focus. */
  agentComposerFocused: boolean
  /** The message box can take text (it is disabled when no assistant is installed). */
  agentComposerUsable: boolean
}

export type TourSurface = "app" | "browser"

export interface Quest {
  id: string
  /** A short, playful name for the step. */
  title: string
  /** What to do, one or two sentences. */
  prompt: string
  /** Keys shown under the prompt, each one a `Kbd`; `+` joins a chord. */
  keys?: string[]
  /** A second, more literal nudge shown after "Show me". */
  hint: string
  /** Said when the step is done. */
  cheer: string
  /** Only offered on this surface. */
  only?: TourSurface
  /** CSS selector of what to spotlight right now, or null for none. */
  target: (now: TourSnapshot) => string | null
  done: (now: TourSnapshot, start: TourSnapshot) => boolean
}

/**
 * Not a selector: the spotlight resolves it to the block holding the caret,
 * or the lowest block on screen, so a long document gets one line lit and not
 * the whole page.
 */
export const CARET_BLOCK = "@caret-block"
export const AGENT_COMPOSER = '[aria-label="Document panel"] textarea[aria-label^="Message "]'
const panelTarget = (tab: string, inside = '[aria-label="Document panel"]') => (now: TourSnapshot) =>
  !now.panelOpen ? '[aria-label="Sidebar"]'
    : now.panelTab !== tab ? `[data-tour="panel-tab-${tab}"]`
      : inside
const onAgentTab = (snapshot: TourSnapshot) => snapshot.panelOpen && snapshot.panelTab === "agent"

const isPlaceholderTitle = (title: string) => /^\s*(untitled( document)?)?\s*$/i.test(title)

export const QUESTS: Quest[] = [
  {
    id: "name",
    title: "Name your masterpiece",
    prompt: "Every great document needs a name. Double-click the title up top and give this one yours.",
    keys: ["Double-click", "Enter"],
    hint: "It's the name in the middle of the header. Type anything, then press Enter.",
    cheer: "Ooh, fancy. It already looks important.",
    target: () => '[data-tour="title"]',
    done: (now, start) => now.title.trim() !== start.title.trim() && !isPlaceholderTitle(now.title),
  },
  {
    id: "write",
    title: "Write your first line",
    prompt: "Click anywhere on the page and type a sentence. Anything goes: a fact, a wish, what you had for lunch.",
    hint: "Click into the white page and type at least a dozen characters.",
    cheer: "Look at you, a writer. The page is yours now.",
    target: () => CARET_BLOCK,
    done: (now, start) => now.textLength - start.textLength >= 12,
  },
  {
    id: "bold",
    title: "Make a word shout",
    prompt: "Select a word you just wrote and make it bold.",
    keys: ["⌘+B"],
    hint: `Double-click a word to select it, then press ${modDisplay("⌘+B")} or the B in the toolbar that appears over it.`,
    cheer: "BOLD. Exactly as loud as it should be.",
    target: () => CARET_BLOCK,
    done: (now, start) => now.boldCount > start.boldCount,
  },
  {
    id: "heading",
    title: "Summon the slash menu",
    prompt: "On an empty line, type / and pick Heading 1. The slash menu has every block: tables, charts, diagrams, code.",
    keys: ["Enter", "/", "heading"],
    hint: "Press Enter for a fresh line, type /heading, then press Enter again.",
    cheer: "A heading! Your outline just grew a branch.",
    target: () => CARET_BLOCK,
    done: (now, start) => now.headingCount > start.headingCount,
  },
  {
    id: "code",
    title: "Drop in some code",
    prompt: "Type /code on an empty line to add a code block, then write a line or two. Any language, highlighted as you type.",
    keys: ["/", "code"],
    hint: "Press Enter for a fresh line, type /code, press Enter, then type something like print(\"hello\").",
    cheer: "Beautiful syntax. Your future self thanks you.",
    target: () => CARET_BLOCK,
    done: (now, start) => now.codeCount > start.codeCount,
  },
  {
    id: "style",
    title: "Try on a new look",
    prompt: "Open the sidebar, go to Format, and change something: the typeface, the accent color or the headings.",
    hint: "Press the panel button at the top right, pick the Format tab, then change the Typeface or pick a color.",
    cheer: "Stunning. The whole document changed outfits at once.",
    target: panelTarget("format"),
    done: (now, start) => now.publishingKey !== start.publishingKey,
  },
  {
    id: "agent",
    title: "Find me in the sidebar",
    prompt: "Open the Chipi tab in the sidebar and click into the message box. That's where I live: I can draft, fix and restyle this document with you, thinking with the AI on your computer.",
    hint: "Press the panel button at the top right, pick the Chipi tab, then click the box that says \"Ask for an edit\". No need to send anything.",
    cheer: "That's my spot. Say hi anytime; I read and edit this very file.",
    only: "app",
    target: panelTarget("agent", AGENT_COMPOSER),
    // Clicking into the box, so a panel already open on Agent doesn't finish the quest by itself.
    // With no assistant installed the box is disabled, and opening the tab is all there is to do.
    done: (now, start) => onAgentTab(now) && (now.agentComposerUsable
      ? now.agentComposerFocused && !start.agentComposerFocused
      : !onAgentTab(start)),
  },
  {
    id: "palette",
    title: "Find anything, fast",
    prompt: "Open the command palette. Every action lives in there, so you never have to hunt for a button.",
    keys: ["⌘+⇧+K"],
    hint: `Press ${modDisplay("⌘+⇧+K")}, or the magnifying glass in the header.`,
    cheer: "Now you know the secret door.",
    target: () => '[aria-label="Command palette"]',
    done: (now) => now.commandMenuOpen,
  },
  {
    id: "export",
    title: "Make it real",
    prompt: "Open Export to see your document as a PDF, ready to print or send.",
    hint: "Press the export button in the header, the arrow pointing down.",
    cheer: "That's a real, printable PDF. You did that.",
    only: "app",
    target: () => '[data-tour="export"]',
    done: (now) => now.exportOpen,
  },
]

export function questsFor(surface: TourSurface): Quest[] {
  return QUESTS.filter((quest) => !quest.only || quest.only === surface)
}

/** The first quest not yet done or skipped, or undefined when the tour is over. */
export function currentQuest(quests: Quest[], finished: readonly string[]): Quest | undefined {
  return quests.find((quest) => !finished.includes(quest.id))
}

interface TourNode {
  type?: unknown
  text?: unknown
  bold?: unknown
  children?: unknown
}

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

/** Counts what the quests look for in a Plate value. */
export function measureDocument(children: readonly unknown[]): Pick<TourSnapshot, "textLength" | "boldCount" | "headingCount" | "codeCount"> {
  const counts = { textLength: 0, boldCount: 0, headingCount: 0, codeCount: 0 }
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return
    const { type, text, bold, children: kids } = node as TourNode
    if (typeof text === "string") {
      counts.textLength += text.trim().length
      if (bold === true) counts.boldCount += text.trim().length
      return
    }
    if (typeof type === "string") {
      if (HEADINGS.has(type)) counts.headingCount += 1
      if (type === "code_block") counts.codeCount += 1
    }
    if (Array.isArray(kids)) kids.forEach(visit)
  }
  children.forEach(visit)
  return counts
}
