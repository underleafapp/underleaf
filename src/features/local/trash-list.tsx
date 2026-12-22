import { FileTextIcon } from "@underleaf/document-export/product-icons"

import { formatRelativeTime } from "@/lib/use-relative-time"
import { cn } from "@/lib/utils"
import { onDocumentContextMenu, type DocumentActions } from "./local-document-card"
import type { LocalDocument } from "./local-home-client"

/** The trash as a list: a document's name and when it was deleted. A click selects; the buttons below act on it. */
export function TrashList({ files, choice, actionsFor, onChoose }: {
  files: LocalDocument[]
  choice: string | null
  actionsFor(document: LocalDocument): DocumentActions
  onChoose(path: string): void
}) {
  return (
    <ul aria-label="Trash" className="flex flex-col gap-0.5">
      {files.map((file) => {
        const chosen = file.path === choice
        return (
          <li key={file.path} data-document-path={file.path} onContextMenu={(event) => { onChoose(file.path); onDocumentContextMenu(actionsFor(file))(event) }}>
            <button
              type="button"
              data-open-area
              aria-pressed={chosen}
              onClick={() => onChoose(file.path)}
              className={cn("ui-focus flex min-h-9 w-full cursor-default items-center gap-2.5 rounded-md px-2.5 text-left text-ui", chosen ? "bg-fill-selected" : "hover:bg-fill-hover")}
            >
              <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={file.title}>{file.title}</span>
              <span className="shrink-0 text-muted-foreground">Deleted {formatRelativeTime(file.trashedAt ?? file.modifiedAt)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
