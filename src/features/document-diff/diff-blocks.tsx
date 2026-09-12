"use client"

import {
  ArrowSquareOutIcon,
  CodeIcon,
  InfoIcon,
  QuotesIcon,
  SlidersHorizontalIcon,
  TableIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextTIcon,
} from "@phosphor-icons/react"

import {
  humanizeBlockType,
  type DocumentBlockChange,
  type DiffTextToken,
  type DocumentMetadataChange,
} from "@/editor/document/diff"
import { cn } from "@/lib/utils"

function formatMetadataValue(value: unknown): string {
  if (typeof value === "string") return value || "(empty)"
  const result = JSON.stringify(value, null, 2)
  return result === undefined ? "(empty)" : result
}

function changeLabel(change: DocumentBlockChange): string {
  if (change.kind === "added") return "Added"
  if (change.kind === "removed") return "Deleted"
  if (change.kind === "moved") return "Moved"
  return change.moved ? "Changed · moved" : "Changed"
}

function badgeTone(change: DocumentBlockChange): string {
  if (change.kind === "added") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
  if (change.kind === "removed") return "bg-rose-500/15 text-rose-700 dark:text-rose-300"
  if (change.kind === "moved") return "bg-amber-500/15 text-amber-700 dark:text-amber-300"
  return "bg-sky-500/15 text-sky-700 dark:text-sky-300"
}

function BlockTypeIcon({ type }: { type?: string }) {
  switch (type) {
    case "h1":
      return <TextHOneIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "h2":
      return <TextHTwoIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return <TextHThreeIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "code_block":
      return <CodeIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "table":
    case "tr":
    case "td":
    case "th":
      return <TableIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "blockquote":
      return <QuotesIcon className="size-3.5 text-muted-foreground shrink-0" />
    case "callout":
      return <InfoIcon className="size-3.5 text-muted-foreground shrink-0" />
    default:
      return <TextTIcon className="size-3.5 text-muted-foreground shrink-0" />
  }
}

function InlineText({ tokens, side }: { tokens: DiffTextToken[]; side: "old" | "new" }) {
  const visible = tokens.filter((token) => token.type === "equal" || token.type === (side === "old" ? "removed" : "added"))
  return (
    <span className="whitespace-pre-wrap break-words leading-relaxed">
      {visible.map((token, index) => (
        <span
          key={`${token.type}-${index}`}
          className={cn(
            token.type === "removed" && "rounded-xs bg-rose-500/20 text-rose-950 dark:text-rose-100 px-0.5",
            token.type === "added" && "rounded-xs bg-emerald-500/25 text-emerald-950 dark:text-emerald-100 font-medium px-0.5",
          )}
        >
          {token.text}
        </span>
      ))}
    </span>
  )
}

function DiffHeader({ change, onJump }: { change: DocumentBlockChange; onJump?: (id: string) => void }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-3 py-1.5 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <BlockTypeIcon type={nodeType} />
        <span className="font-medium text-foreground truncate">{humanizeBlockType(nodeType)}</span>
        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", badgeTone(change))}>{changeLabel(change)}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0 text-muted-foreground text-[11px]">
        {change.kind === "added" && typeof change.newIndex === "number" && <span>line {change.newIndex + 1}</span>}
        {change.kind === "removed" && typeof change.oldIndex === "number" && <span>line {change.oldIndex + 1}</span>}
        {change.kind !== "added" && change.kind !== "removed" && typeof change.newIndex === "number" && <span>line {change.newIndex + 1}</span>}
        {onJump && (
          <button type="button" onClick={() => onJump(change.id)} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer" title="Jump to block in editor">
            <ArrowSquareOutIcon className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

function DiffTextRow({ change, side, textFontClass }: { change: DocumentBlockChange; side: "old" | "new"; textFontClass: string }) {
  const removed = side === "old"
  const index = removed ? change.oldIndex : change.newIndex
  return (
    <div className={cn("flex items-stretch", removed ? "bg-rose-500/[0.05] dark:bg-rose-500/[0.10]" : "bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10]")}>
      <div className={cn("flex w-10 shrink-0 select-none items-center justify-between border-r px-2 font-mono text-[10px]", removed ? "border-rose-500/20 bg-rose-500/[0.08] text-rose-700 dark:text-rose-400" : "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-400")}>
        <span>{typeof index === "number" ? index + 1 : ""}</span>
        <span className="font-bold">{removed ? "−" : "+"}</span>
      </div>
      <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed", textFontClass)}><InlineText tokens={change.textDiff?.tokens ?? []} side={side} /></div>
    </div>
  )
}

export function UnifiedDiffBlock({ change, onJump }: { change: DocumentBlockChange; onJump?: (id: string) => void }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  const textFontClass = nodeType === "code_block" || nodeType === "equation" ? "font-mono" : "font-sans"
  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs transition-all">
      <DiffHeader change={change} onJump={onJump} />
      {change.textDiff ? (
        <div className="divide-y divide-border/20 text-xs"><DiffTextRow change={change} side="old" textFontClass={textFontClass} /><DiffTextRow change={change} side="new" textFontClass={textFontClass} /></div>
      ) : change.kind === "removed" ? (
        <DiffTextRowStatic change={change} side="old" textFontClass={textFontClass} />
      ) : change.kind === "added" ? (
        <DiffTextRowStatic change={change} side="new" textFontClass={textFontClass} />
      ) : (
        <div className="p-2.5 text-xs text-muted-foreground">Block properties changed.</div>
      )}
    </div>
  )
}

function DiffTextRowStatic({ change, side, textFontClass }: { change: DocumentBlockChange; side: "old" | "new"; textFontClass: string }) {
  const removed = side === "old"
  const index = removed ? change.oldIndex : change.newIndex
  const text = removed ? change.oldText : change.newText
  return (
    <div className={cn("flex items-stretch text-xs", removed ? "bg-rose-500/[0.05] dark:bg-rose-500/[0.10]" : "bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10]")}>
      <div className={cn("flex w-10 shrink-0 select-none items-center justify-between border-r px-2 font-mono text-[10px]", removed ? "border-rose-500/20 bg-rose-500/[0.08] text-rose-700 dark:text-rose-400" : "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-400")}>
        <span>{typeof index === "number" ? index + 1 : ""}</span><span className="font-bold">{removed ? "−" : "+"}</span>
      </div>
      <div className={cn("flex-1 p-2 whitespace-pre-wrap break-words leading-relaxed text-foreground/85", textFontClass)}>{text || "(empty block)"}</div>
    </div>
  )
}

export function SplitDiffBlock({ change, onJump }: { change: DocumentBlockChange; onJump?: (id: string) => void }) {
  const node = change.newNode ?? change.oldNode
  const nodeType = node && typeof node === "object" && "type" in node && typeof node.type === "string" ? node.type : "block"
  const textFontClass = nodeType === "code_block" || nodeType === "equation" ? "font-mono" : "font-sans"
  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs transition-all">
      <DiffHeader change={change} onJump={onJump} />
      <div className="grid grid-cols-2 divide-x divide-border/40 text-xs">
        <div className={cn("p-2.5 whitespace-pre-wrap break-words leading-relaxed", change.kind === "removed" || change.kind === "modified" ? "bg-rose-500/[0.04] dark:bg-rose-500/[0.08]" : "bg-muted/5")}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-mono text-muted-foreground border-b border-border/20 pb-0.5"><span>Snapshot {typeof change.oldIndex === "number" ? `#${change.oldIndex + 1}` : ""}</span>{change.kind !== "added" && <span className="text-rose-600 dark:text-rose-400 font-bold">−</span>}</div>
          <div className={textFontClass}>{change.textDiff ? <InlineText tokens={change.textDiff.tokens} side="old" /> : change.kind === "removed" ? <span className="text-foreground/80">{change.oldText || "(empty block)"}</span> : change.kind === "added" ? <span className="text-muted-foreground/50 italic">(not present)</span> : <span className="text-foreground/80">{change.oldText}</span>}</div>
        </div>
        <div className={cn("p-2.5 whitespace-pre-wrap break-words leading-relaxed", change.kind === "added" || change.kind === "modified" ? "bg-emerald-500/[0.04] dark:bg-emerald-500/[0.08]" : "bg-muted/5")}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-mono text-muted-foreground border-b border-border/20 pb-0.5"><span>Working copy {typeof change.newIndex === "number" ? `#${change.newIndex + 1}` : ""}</span>{change.kind !== "removed" && <span className="text-emerald-600 dark:text-emerald-400 font-bold">+</span>}</div>
          <div className={textFontClass}>{change.textDiff ? <InlineText tokens={change.textDiff.tokens} side="new" /> : change.kind === "added" ? <span className="text-foreground/90">{change.newText || "(empty block)"}</span> : change.kind === "removed" ? <span className="text-muted-foreground/50 italic">(deleted)</span> : <span className="text-foreground/90">{change.newText}</span>}</div>
        </div>
      </div>
    </div>
  )
}

export function BlockChange({ change, viewMode, onJump }: { change: DocumentBlockChange; viewMode: "unified" | "split"; onJump?: (id: string) => void }) {
  return <article data-testid={`diff-block-${change.id}`}>{viewMode === "split" ? <SplitDiffBlock change={change} onJump={onJump} /> : <UnifiedDiffBlock change={change} onJump={onJump} />}</article>
}

export function MetadataChange({ change }: { change: DocumentMetadataChange }) {
  const label = change.field === "title" ? "Title" : change.field === "publishing" ? "Publishing settings" : "Variables"
  return (
    <article className="overflow-hidden rounded-lg border border-border/60 bg-card text-card-foreground shadow-2xs" data-testid={`diff-metadata-${change.field}`}>
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-3 py-1.5 text-xs"><div className="flex items-center gap-2"><SlidersHorizontalIcon className="size-3.5 text-muted-foreground" /><span className="font-medium text-foreground">{label}</span></div><span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">Changed</span></div>
      <div className="divide-y divide-border/20 text-xs">
        <div className="flex items-stretch bg-rose-500/[0.05] dark:bg-rose-500/[0.10]"><div className="flex w-8 shrink-0 select-none items-center justify-center border-r border-rose-500/20 bg-rose-500/[0.08] px-1 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-400">−</div><div className="flex-1 p-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/80">{formatMetadataValue(change.oldValue)}</div></div>
        <div className="flex items-stretch bg-emerald-500/[0.05] dark:bg-emerald-500/[0.10]"><div className="flex w-8 shrink-0 select-none items-center justify-center border-r border-emerald-500/20 bg-emerald-500/[0.08] px-1 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-400">+</div><div className="flex-1 p-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/90">{formatMetadataValue(change.newValue)}</div></div>
      </div>
    </article>
  )
}

function DiffStatBar({ summary }: { summary: { added: number; removed: number; modified: number; moved: number } }) {
  const total = summary.added + summary.removed + summary.modified + summary.moved
  if (total === 0) return null
  const totalBoxes = 5
  const addedBoxes = Math.round((summary.added / total) * totalBoxes)
  const removedBoxes = Math.round((summary.removed / total) * totalBoxes)
  const modifiedBoxes = Math.min(totalBoxes - addedBoxes - removedBoxes, Math.round(((summary.modified + summary.moved) / total) * totalBoxes))
  const emptyBoxes = Math.max(0, totalBoxes - addedBoxes - removedBoxes - modifiedBoxes)
  return <div className="flex items-center gap-0.5" title={`+${summary.added} -${summary.removed} ~${summary.modified + summary.moved}`}>{Array.from({ length: addedBoxes }).map((_, i) => <span key={`add-${i}`} className="size-2 rounded-xs bg-emerald-500 dark:bg-emerald-400" />)}{Array.from({ length: removedBoxes }).map((_, i) => <span key={`rem-${i}`} className="size-2 rounded-xs bg-rose-500 dark:bg-rose-400" />)}{Array.from({ length: modifiedBoxes }).map((_, i) => <span key={`mod-${i}`} className="size-2 rounded-xs bg-sky-500 dark:bg-sky-400" />)}{Array.from({ length: emptyBoxes }).map((_, i) => <span key={`empty-${i}`} className="size-2 rounded-xs bg-muted-foreground/30" />)}</div>
}

export function Summary({ summary }: { summary: { added: number; removed: number; modified: number; moved: number } }) {
  return <div className="flex items-center gap-2.5"><DiffStatBar summary={summary} /><div className="flex flex-wrap items-center gap-1.5 text-xs font-medium"><span className="text-emerald-700 dark:text-emerald-300">+{summary.added} added</span><span className="text-rose-700 dark:text-rose-300">-{summary.removed} removed</span><span className="text-sky-700 dark:text-sky-300">{summary.modified} changed</span>{summary.moved > 0 && <span className="text-amber-700 dark:text-amber-300">{summary.moved} moved</span>}</div></div>
}
