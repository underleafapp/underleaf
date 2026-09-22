import type { ReasoningEffort } from "@/types/models"
import type { InputAttachment, UploadAttachmentResult } from "@/features/agent-composer/attachment-queue"

export interface ChatInputProps {
  onSend: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  onQueue?: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  onSteer?: (text: string, attachments?: InputAttachment[]) => void | boolean | Promise<void | boolean>
  followUpMode?: "queue" | "steer"
  onFollowUpModeChange?: (mode: "queue" | "steer") => void
  onAbort?: () => void
  disabled?: boolean
  blockSend?: boolean
  placeholder?: string
  modelName?: string
  modelPreference?: string
  onModelPreferenceChange?: (model: string) => void
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  userPlan?: string
  onAuthRequired?: () => void
  requiresAuth?: boolean
  focusRequestId?: string
  onUploadAttachment?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string | UploadAttachmentResult>
  onUploadImage?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string>
}
