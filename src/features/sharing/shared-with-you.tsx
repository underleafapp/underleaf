import { useQuery } from "@tanstack/react-query"
import { UsersIcon } from "@phosphor-icons/react"
import { listSharedWithMe } from "@/features/sharing/sharing-api"

function relativeTime(timestamp: number): string {
  const minutes = Math.round((Date.now() - timestamp) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/** Documents other people shared with the signed-in person. Hidden when there are none. */
export function SharedWithYou({ onOpen }: { onOpen: (id: string) => void }) {
  const { data } = useQuery({ queryKey: ["shared-documents"], queryFn: ({ signal }) => listSharedWithMe(signal), staleTime: 30_000 })
  if (!data || data.length === 0) return null
  return (
    <section className="mb-6" aria-label="Shared with you">
      <h2 className="mb-3 text-sm text-muted-foreground">Shared with you</h2>
      <div className="flex flex-col gap-1.5">
        {data.map((document) => (
          <button
            type="button"
            key={document.id}
            onClick={() => onOpen(document.id)}
            className="flex items-center gap-3 rounded-xl bg-neutral-100/70 px-4 py-3 text-left transition-colors hover:bg-neutral-200/60 dark:bg-neutral-800/50 dark:hover:bg-neutral-700/60"
          >
            <UsersIcon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{document.title || "Untitled document"}</div>
              <div className="truncate text-xs text-muted-foreground/70">
                {document.owner.name ?? document.owner.email} · {document.role === "editor" ? "Can edit" : "Can view"} · {relativeTime(document.updatedAt)}
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}
