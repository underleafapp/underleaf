import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { CheckIcon } from "@phosphor-icons/react"
import { filterSlashCommands, groupSlashCommands } from "@/lib/slash-commands"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

export const SLASH_COMMAND_LIST_ID = "underleaf-slash-command-list"

export type SlashMenuPosition = {
  left: number
  top: number
  bottom: number
}

export function SlashCommandMenu({
  query,
  position,
  activeType,
  canInsert,
  onActiveTypeChange,
  onSelect,
}: {
  query: string
  position: SlashMenuPosition
  activeType: BlockType | null
  canInsert: (type: BlockType) => boolean
  onActiveTypeChange: (type: BlockType) => void
  onSelect: (type: BlockType) => void
}) {
  const activeOptionRef = useRef<HTMLButtonElement>(null)
  const items = filterSlashCommands(query)
  const groups = groupSlashCommands(items)
  const width = Math.min(320, Math.max(240, window.innerWidth - 16))
  const estimatedHeight = Math.min(360, 62 + items.length * 42)
  const left = Math.max(8, Math.min(position.left, window.innerWidth - width - 8))
  const below = position.bottom + 6
  const top = below + estimatedHeight <= window.innerHeight
    ? below
    : Math.max(8, position.top - estimatedHeight - 6)

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView?.({ block: "nearest" })
  }, [activeType])

  return createPortal(
    <div
      id={SLASH_COMMAND_LIST_ID}
      role="listbox"
      aria-label="Insert block"
      className="fixed z-[80] max-h-[22.5rem] overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl"
      style={{ left, top, width }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
        {query ? `Blocks matching “${query}”` : "Insert a block"}
      </div>
      {groups.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-muted-foreground">No matching blocks</p>
      ) : groups.map(({ group, items: groupItems }) => (
        <div key={group} role="group" aria-label={group} className="mb-1 last:mb-0">
          <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">{group}</p>
          {groupItems.map((item) => {
            const disabled = !canInsert(item.type)
            const active = activeType === item.type
            const ItemIcon = item.icon
            return (
              <button
                ref={active ? activeOptionRef : undefined}
                id={`slash-command-${item.type}`}
                key={item.type}
                type="button"
                role="option"
                aria-selected={active}
                aria-disabled={disabled}
                disabled={disabled}
                onMouseEnter={() => { if (!disabled) onActiveTypeChange(item.type) }}
                onClick={() => { if (!disabled) onSelect(item.type) }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left outline-none transition-colors",
                  active && !disabled && "bg-accent text-accent-foreground",
                  !active && !disabled && "hover:bg-accent/70",
                  disabled && "cursor-not-allowed opacity-45",
                )}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background/70">
                  <ItemIcon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{item.label}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {disabled ? "Plan limit reached" : item.keywords.slice(1, 3).join(" · ")}
                  </span>
                </span>
                {active && !disabled && <CheckIcon className="size-3.5 shrink-0 text-muted-foreground" />}
              </button>
            )
          })}
        </div>
      ))}
      <div className="sticky bottom-0 mt-1 flex gap-3 border-t bg-popover px-2 py-1.5 text-[9px] text-muted-foreground">
        <span>↑↓ Navigate</span><span>↵ Insert</span><span>Esc Close</span>
      </div>
    </div>,
    document.body,
  )
}
