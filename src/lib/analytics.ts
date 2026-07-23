import posthog from "posthog-js"
import type { BlockType } from "@/types/block"

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST

export function initAnalytics(userId: string): void {
  if (!POSTHOG_KEY) return
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    person_profiles: "identified_only",
    capture_pageview: false,
    autocapture: false,
    disable_session_recording: import.meta.env.DEV,
    loaded: () => {
      posthog.identify(userId)
    },
  })
}

export function capturePageView(): void {
  if (!POSTHOG_KEY) return
  posthog.capture("$pageview")
}

export function startSessionRecording(): void {
  if (!POSTHOG_KEY) return
  posthog.startSessionRecording()
}

export function identifyUser(userId: string, properties?: Record<string, unknown>): void {
  if (!POSTHOG_KEY) return
  posthog.identify(userId, properties)
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (!POSTHOG_KEY) return
  posthog.capture(event, properties)
}

export const Analytics = {
  blockAdded(type: BlockType, blockCount: number): void {
    trackEvent("block_added", { block_type: type, block_count: blockCount })
  },

  blockRemoved(type: BlockType, blockCount: number): void {
    trackEvent("block_removed", { block_type: type, block_count: blockCount })
  },

  blockReordered(blockCount: number): void {
    trackEvent("block_reordered", { block_count: blockCount })
  },

  blockUpdated(type: BlockType): void {
    trackEvent("block_updated", { block_type: type })
  },

  draftCreated(template: string): void {
    trackEvent("draft_created", { template })
  },

  draftDeleted(): void {
    trackEvent("draft_deleted")
  },

  compileStarted(): void {
    trackEvent("compile_started")
  },

  compileSucceeded(durationMs: number): void {
    trackEvent("compile_succeeded", { duration_ms: durationMs })
  },

  compileFailed(errorType: string, durationMs: number): void {
    trackEvent("compile_failed", { error_type: errorType, duration_ms: durationMs })
  },

  exportPdf(): void {
    trackEvent("export_pdf")
  },

  exportDocx(): void {
    trackEvent("export_docx")
  },

  chatOpened(): void {
    trackEvent("chat_opened")
  },

  chatMessageSent(charCount: number): void {
    trackEvent("chat_message_sent", { char_count: charCount })
  },

  agentToolUsed(toolName: string): void {
    trackEvent("agent_tool_used", { tool_name: toolName })
  },

  templateSelected(templateId: string): void {
    trackEvent("template_selected", { template_id: templateId })
  },

  templateSaved(templateId: string): void {
    trackEvent("template_saved", { template_id: templateId })
  },

  undo(): void {
    trackEvent("undo")
  },

  redo(): void {
    trackEvent("redo")
  },

  imageUploaded(): void {
    trackEvent("image_uploaded")
  },
}
