import prettyBytes from "pretty-bytes"
import { FileTextIcon, ImageIcon, XIcon } from "@phosphor-icons/react"
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import type { QueuedAttachment } from "./attachment-queue"

function statusToAttachmentState(status: QueuedAttachment["status"]): "idle" | "uploading" | "processing" | "error" | "done" {
  switch (status) {
    case "ready": return "done"
    case "uploading": return "uploading"
    case "error": return "error"
  }
}

function fileTypeIcon(file: File) {
  return file.type === "application/pdf" ? <FileTextIcon className="size-4" /> : <ImageIcon className="size-4" />
}

function fileTypeLabel(file: File): string {
  return file.type === "application/pdf" ? "PDF" : "Image"
}

export function AttachmentList({
  attachments,
  onRetry,
  onRemove,
}: {
  attachments: QueuedAttachment[]
  onRetry: (attachment: QueuedAttachment) => void
  onRemove: (id: string) => void
}) {
  if (attachments.length === 0) return null
  return (
    <AttachmentGroup className="mb-2">
      {attachments.map((attachment) => (
        <Attachment key={attachment.id} state={statusToAttachmentState(attachment.status)} size="sm">
          <AttachmentMedia>{fileTypeIcon(attachment.file)}</AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{attachment.file.name}</AttachmentTitle>
            <AttachmentDescription>
              {attachment.uploadError
                ? attachment.uploadError
                : attachment.uploadProgress != null
                  ? `Uploading ${attachment.uploadProgress}%`
                  : `Ready · ${fileTypeLabel(attachment.file)} · ${prettyBytes(attachment.file.size, { binary: true, maximumFractionDigits: 1 })}`}
            </AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            {attachment.status === "error" && (
              <AttachmentAction
                aria-label={`Retry ${attachment.file.name}`}
                onClick={() => onRetry(attachment)}
              >
                Retry
              </AttachmentAction>
            )}
            <AttachmentAction
              aria-label={`Remove ${attachment.file.name}`}
              disabled={attachment.status === "uploading"}
              onClick={() => onRemove(attachment.id)}
            >
              <XIcon weight="regular" className="size-3" />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      ))}
    </AttachmentGroup>
  )
}
