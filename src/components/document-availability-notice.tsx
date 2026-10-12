import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { saveUnavailableDocumentCopy } from "@/editor/document/recover-unavailable-document"
import { useDocumentStore } from "@/editor/document/store"
import { toast } from "sonner"

interface DocumentAvailabilityNoticeProps {
  onExport(): void
  onSaveCopy(draftId: string): void
  onLeave(): Promise<void>
}

export function DocumentAvailabilityNotice({ onExport, onSaveCopy, onLeave }: DocumentAvailabilityNoticeProps) {
  const availability = useDocumentStore(state => state.remoteAvailability)
  const documentId = useDocumentStore(state => state.id)
  const isDirty = useDocumentStore(state => state.globalRevision !== state.savedRevision)
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false)
  const [busy, setBusy] = useState<"copy" | "leave" | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setConfirmLeaveOpen(false)
    setError(null)
  }, [documentId, availability])

  if (availability === "available") return null

  const saveCopy = async () => {
    setError(null)
    setBusy("copy")
    try {
      const result = await saveUnavailableDocumentCopy(documentId)
      if (!result.canNavigate) {
        const message = "A copy of the captured version was saved, but this document changed while it was saving. The current document remains open."
        setError(message)
        toast.error(message)
        return
      }
      onSaveCopy(result.draftId)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save a copy. Please try again."
      setError(message)
      toast.error(message)
    } finally {
      setBusy(null)
    }
  }

  const leave = async () => {
    setError(null)
    setBusy("leave")
    try {
      await onLeave()
      setConfirmLeaveOpen(false)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not leave this document. Please try again."
      setError(message)
      toast.error(message)
    } finally {
      setBusy(null)
    }
  }

  const beginLeave = () => {
    setError(null)
    if (isDirty) setConfirmLeaveOpen(true)
    else void leave()
  }

  return (
    <>
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-4 py-2 text-sm">
        <div className="min-w-0 flex-1">
          <p>
            {availability === "trashed"
              ? "This document was moved to Trash elsewhere. Restore it from All documents to continue saving."
              : "This document was deleted elsewhere."}
            {" Your open content is preserved in this tab. Save a copy to continue editing."}
          </p>
          {error && <p role="alert" className="mt-1 text-destructive">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void saveCopy()} disabled={busy !== null}>
            {busy === "copy" ? "Saving copy…" : "Save a copy"}
          </Button>
          <Button size="sm" variant="outline" onClick={onExport} disabled={busy !== null}>Export a copy</Button>
          <Button size="sm" variant="ghost" onClick={beginLeave} disabled={busy !== null}>
            {busy === "leave" ? "Leaving…" : isDirty ? "Leave without saving" : "Leave document"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmLeaveOpen} onOpenChange={open => busy === null && setConfirmLeaveOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave without saving?</DialogTitle>
            <DialogDescription>
              This document cannot be saved in its current state. Leaving will discard the unsaved changes in this tab. Save a copy or export the content first if you want to keep it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmLeaveOpen(false)} disabled={busy !== null}>Stay here</Button>
            <Button variant="destructive" onClick={() => void leave()} disabled={busy !== null}>
              {busy === "leave" ? "Leaving…" : "Leave and discard changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
