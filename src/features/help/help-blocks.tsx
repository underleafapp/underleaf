import type { ReactNode } from "react"

import type { ContentBlock } from "@/lib/help-content"
import { modDisplay } from "@/lib/platform"

const CALLOUT_LABELS = { tip: "Tip", warning: "Heads up", info: "Note" } as const

/**
 * Render one Help Center block. Plain text blocks sit in a prose run
 * (`proseRuns`); structured ones (shortcuts, commands) sit outside it, so they
 * keep a compact, tabular look (prose has no not-prose escape, index.css).
 */
export function HelpBlock({ block }: { block: ContentBlock }): ReactNode {
  switch (block.type) {
    case "p":
      return <p>{block.text}</p>
    case "ul":
      return (
        <ul>
          {block.items.map((item, index) => <li key={index}>{item}</li>)}
        </ul>
      )
    case "badges":
      return (
        <ul className="my-5 grid grid-cols-1 gap-x-8 gap-y-1.5 text-[15px] text-foreground/80 sm:grid-cols-2">
          {block.items.map((item, index) => (
            <li key={index} className="flex items-center gap-2.5">
              <span aria-hidden="true" className="h-px w-3 shrink-0 bg-foreground/25" />
              {item}
            </li>
          ))}
        </ul>
      )
    case "kbd-list":
      return (
        <dl className="my-5 divide-y divide-border/50 border-y border-border/50">
          {block.items.map((item, index) => (
            <div key={index} className="flex items-center gap-4 py-2.5 text-[15px]">
              <dt className="w-36 shrink-0"><Kbd>{modDisplay(item.key)}</Kbd></dt>
              <dd className="text-foreground/80">{item.desc}</dd>
            </div>
          ))}
        </dl>
      )
    case "shortcut-table":
      return (
        <table className="my-5 w-full text-[15px]">
          <tbody className="divide-y divide-border/50 border-y border-border/50">
            {block.shortcuts.map((shortcut, index) => (
              <tr key={index}>
                <td className="w-44 py-2.5 pr-4 align-top"><Kbd>{modDisplay(shortcut.keys)}</Kbd></td>
                <td className="py-2.5 pr-4 text-foreground/85">{shortcut.action}</td>
                <td className="hidden py-2.5 text-right text-sm text-muted-foreground sm:table-cell">{shortcut.context}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    case "separator":
      return <hr />
    case "callout":
      return (
        <aside className="my-6 border-l-2 border-foreground/15 pl-4 text-[15px] leading-relaxed text-foreground/80">
          <span className="font-medium text-foreground">{CALLOUT_LABELS[block.variant ?? "info"]}.</span> {block.text}
        </aside>
      )
    case "code":
      return (
        <pre className="my-5 overflow-x-auto rounded-lg border border-border/60 bg-muted/40 px-4 py-3 font-mono text-ui leading-relaxed text-foreground/85">
          {block.text.split("\n").map((line, index) => (
            <div key={index} className={line.startsWith("#") ? "text-muted-foreground" : undefined}>{line || " "}</div>
          ))}
        </pre>
      )
  }
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-xs text-foreground/80">
      {children}
    </kbd>
  )
}

/**
 * Consecutive blocks grouped into runs: plain text (paragraphs, lists) goes in prose, the rest stands
 * alone. With `openWithProse` the first run is always a prose one (possibly empty), for a heading.
 */
export function proseRuns(blocks: readonly ContentBlock[], openWithProse = false): { prose: boolean; blocks: ContentBlock[] }[] {
  const runs: { prose: boolean; blocks: ContentBlock[] }[] = openWithProse ? [{ prose: true, blocks: [] }] : []
  for (const block of blocks) {
    const prose = block.type === "p" || block.type === "ul"
    const last = runs.at(-1)
    if (last && last.prose === prose) last.blocks.push(block)
    else runs.push({ prose, blocks: [block] })
  }
  return runs
}
