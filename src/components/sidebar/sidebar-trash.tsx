import { TrashIcon, ArrowCounterClockwiseIcon, XIcon } from "@phosphor-icons/react"
import { SidebarSection } from "./sidebar-section"
import type { TrashedDraftMeta } from "@/lib/sidebar-storage"

export interface SidebarTrashProps {
  trashed: TrashedDraftMeta[]
  onRestore: (id: string) => void
  onPermanentDelete: (id: string) => void
  onEmptyTrash: () => void
}

export function SidebarTrash({
  trashed,
  onRestore,
  onPermanentDelete,
  onEmptyTrash,
}: SidebarTrashProps) {
  return (
    <SidebarSection
      id="trash"
      title="Trash"
      count={trashed.length}
      defaultOpen={false}
      action={
        trashed.length > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onEmptyTrash()
            }}
            title="Empty trash"
            aria-label="Empty trash"
            className="text-[10px] text-destructive hover:underline px-1 py-0.5 rounded cursor-pointer"
          >
            Empty
          </button>
        ) : undefined
      }
    >
      {trashed.length === 0 ? (
        <p className="px-2.5 py-1.5 text-xs text-muted-foreground/60 italic">
          Trash is empty
        </p>
      ) : (
        <div className="space-y-0.5">
          {trashed.map((d) => (
            <div
              key={d.id}
              className="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors select-none text-muted-foreground"
            >
              <TrashIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
              <span className="truncate flex-1 line-through opacity-80" title={d.title}>
                {d.title || "Untitled"}
              </span>

              <div className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRestore(d.id)}
                  title="Restore document"
                  aria-label={`Restore ${d.title || "document"}`}
                  className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowCounterClockwiseIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onPermanentDelete(d.id)}
                  title="Delete permanently"
                  aria-label={`Permanently delete ${d.title || "document"}`}
                  className="size-5 flex items-center justify-center rounded-md hover:bg-destructive/20 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                >
                  <XIcon className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </SidebarSection>
  )
}
