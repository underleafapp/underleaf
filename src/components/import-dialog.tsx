import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { FileTextIcon, UploadIcon } from "@phosphor-icons/react"

export type ImportFileType = "underleaf" | "pdf" | "docx"

interface ImportDialogProps {
  open: boolean
  fileName: string
  fileType: ImportFileType
  summary: string
  onNewDraft: () => void
  onAppend: () => void
  onCancel: () => void
}

export function ImportDialog({
  open,
  fileName,
  fileType,
  summary,
  onNewDraft,
  onAppend,
  onCancel,
}: ImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(open) => { if (!open) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              {fileType === "underleaf" ? (
                <UploadIcon className="size-5 text-primary" />
              ) : (
                <FileTextIcon className="size-5 text-primary" />
              )}
            </div>
            <DialogTitle>Import {fileName}</DialogTitle>
          </div>
          <DialogDescription className="pt-2">
            {summary}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="outline" onClick={onAppend}>
            Append to current
          </Button>
          <Button onClick={onNewDraft}>
            New draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
