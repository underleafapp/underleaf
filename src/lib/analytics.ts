import posthog from "posthog-js"
import type { BlockType } from "@/types/block"
import { logger } from "@/lib/client-logger"

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"

export function initAnalytics(): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      person_profiles: "identified_only",
      capture_pageview: false,
      capture_pageleave: true,
      autocapture: false,
      disable_session_recording: import.meta.env.DEV,
    })
  } catch (error) {
    logger.warn("[Analytics] init failed", { error: String(error) })
  }
}

export function capturePageView(): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.capture("$pageview")
  } catch (error) {
    logger.warn("[Analytics] failed to capture pageview", { error: String(error) })
  }
}

// With capture_pageview: false PostHog never instruments SPA route changes, so
// it would never emit $pageleave on in-app navigation (only on pagehide).
// Fire it manually for the route being left, passing the left URL explicitly
// since window.location has already moved on by the time this runs.
export function capturePageLeave(url?: string): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.capture("$pageleave", url ? { $current_url: url } : {})
  } catch (error) {
    logger.warn("[Analytics] failed to capture pageleave", { error: String(error) })
  }
}

export function startSessionRecording(): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.startSessionRecording()
  } catch (error) {
    logger.warn("[Analytics] failed to start session recording", { error: String(error) })
  }
}

export function stopSessionRecording(): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.stopSessionRecording()
  } catch (error) {
    logger.warn("[Analytics] failed to stop session recording", { error: String(error) })
  }
}

export function identifyUser(userId: string, properties?: Record<string, unknown>): void {
  if (!POSTHOG_KEY) return
  try {
    posthog.identify(userId, { environment: APP_ENV, ...properties })
  } catch (error) {
    logger.warn("[Analytics] failed to identify user", { error: String(error) })
  }
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (import.meta.env.DEV) {
    logger.debug(`[Analytics] ${event}`, properties ?? undefined)
  }
  if (!POSTHOG_KEY) return
  try {
    posthog.capture(event, { ...properties, environment: APP_ENV })
  } catch (error) {
    logger.warn(`[Analytics] failed to capture ${event}`, { error: String(error) })
  }
}

export interface CompileFailureInfo {
  durationMs?: number
  message?: string
  errorCount?: number
  initWaitMs?: number
  engineWasReady?: boolean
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

  blockContentEdited(blockType: BlockType, charCount: number): void {
    trackEvent("block_content_edited", { block_type: blockType, char_count: charCount })
  },

  blockToggled(blockType: BlockType, enabled: boolean): void {
    trackEvent("block_toggled", { block_type: blockType, enabled })
  },

  draftCreated(template: string): void {
    trackEvent("draft_created", { template })
  },

  draftDeleted(): void {
    trackEvent("draft_deleted")
  },

  draftRenamed(): void {
    trackEvent("draft_renamed")
  },

  manualSave(blockCount: number): void {
    trackEvent("manual_save", { block_count: blockCount })
  },

  compileStarted(): void {
    trackEvent("compile_started")
  },

  compileSucceeded(durationMs: number): void {
    trackEvent("compile_succeeded", { duration_ms: durationMs })
  },

  typstEngineReady(info: { durationMs: number; source: string; effectiveType?: string; downlinkMbps?: number }): void {
    const properties: Record<string, unknown> = { duration_ms: info.durationMs, source: info.source }
    if (info.effectiveType) properties.effective_type = info.effectiveType
    if (info.downlinkMbps !== undefined) properties.downlink_mbps = info.downlinkMbps
    trackEvent("typst_engine_ready", properties)
  },

  firstCompile(info: { ttfcMs: number; initWaitMs: number; engineWasReady: boolean }): void {
    trackEvent("first_compile", {
      ttfc_ms: info.ttfcMs,
      init_wait_ms: info.initWaitMs,
      engine_was_ready: info.engineWasReady,
    })
  },

  compileFailed(errorType: string, info?: CompileFailureInfo): void {
    const properties: Record<string, unknown> = { error_type: errorType }
    if (info?.durationMs !== undefined) properties.duration_ms = info.durationMs
    if (info?.message !== undefined) properties.error_message = info.message
    if (info?.errorCount !== undefined) properties.error_count = info.errorCount
    if (info?.initWaitMs !== undefined) properties.init_wait_ms = info.initWaitMs
    if (info?.engineWasReady !== undefined) properties.engine_was_ready = info.engineWasReady
    trackEvent("compile_failed", properties)
  },

  exportPdf(): void {
    trackEvent("export_pdf")
  },

  exportDocx(): void {
    trackEvent("export_docx")
  },

  exportBlock(format: "png" | "svg", blockType: string): void {
    trackEvent("export_block", { format, block_type: blockType })
  },

  exportMarkdown(): void {
    trackEvent("export_markdown")
  },

  exportHtml(): void {
    trackEvent("export_html")
  },

  chatMessageSent(charCount: number, mode?: "plan" | "build"): void {
    trackEvent("chat_message_sent", { char_count: charCount, ...(mode ? { mode } : {}) })
  },

  agentModeChanged(mode: "plan" | "build"): void {
    trackEvent("agent_mode_changed", { mode })
  },

  agentTabOpened(): void {
    trackEvent("agent_tab_opened")
  },

  agentTabClosed(): void {
    trackEvent("agent_tab_closed")
  },

  agentChangesAccepted(blockCount: number): void {
    trackEvent("agent_changes_accepted", { block_count: blockCount })
  },

  agentChangesRejected(blockCount: number): void {
    trackEvent("agent_changes_rejected", { block_count: blockCount })
  },

  inlineAiAction(action: string): void {
    trackEvent("inline_ai_action", { action })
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

  templatePickerOpened(): void {
    trackEvent("template_picker_opened")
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

  themeChanged(theme: string): void {
    trackEvent("theme_changed", { theme })
  },

  keyboardShortcut(shortcut: string): void {
    trackEvent("keyboard_shortcut", { shortcut })
  },

  previewOpened(): void {
    trackEvent("preview_opened")
  },

  previewClosed(): void {
    trackEvent("preview_closed")
  },

  previewFullSizeOpened(): void {
    trackEvent("preview_full_size_opened")
  },

  previewFullSizeDownloaded(): void {
    trackEvent("preview_full_size_downloaded")
  },

  sourceViewToggled(enabled: boolean): void {
    trackEvent("source_view_toggled", { enabled })
  },

  fileImported(fileType: string, blockCount: number, metadata?: {
    pageCount?: number
    warningCount?: number
    durationMs?: number
    partial?: boolean
    localOcr?: boolean
  }): void {
    trackEvent("file_imported", {
      file_type: fileType,
      block_count: blockCount,
      ...(metadata?.pageCount !== undefined ? { page_count: metadata.pageCount } : {}),
      ...(metadata?.warningCount !== undefined ? { warning_count: metadata.warningCount } : {}),
      ...(metadata?.durationMs !== undefined ? { duration_ms: metadata.durationMs } : {}),
      ...(metadata?.partial !== undefined ? { partial: metadata.partial } : {}),
      ...(metadata?.localOcr !== undefined ? { local_ocr: metadata.localOcr } : {}),
    })
  },

  templateChanged(templateId: string): void {
    trackEvent("template_changed", { template_id: templateId })
  },

  pdfOptionChanged(option: string, value: unknown): void {
    trackEvent("pdf_option_changed", { option, value: String(value) })
  },

  draftSwitched(): void {
    trackEvent("draft_switched")
  },

  versionHistoryOpened(): void {
    trackEvent("version_history_opened")
  },

  versionRestored(versionCount: number): void {
    trackEvent("version_restored", { version_count: versionCount })
  },

  aiFixRequested(): void {
    trackEvent("ai_fix_requested")
  },

  upgradeDialogViewed(reason: string): void {
    trackEvent("upgrade_dialog_viewed", { reason })
  },

  upgradeClicked(): void {
    trackEvent("upgrade_clicked")
  },

  downloadSignInRequired(): void {
    trackEvent("download_signin_required")
  },

  draftLimitHit(): void {
    trackEvent("draft_limit_hit")
  },

  userSignedIn(method: string): void {
    trackEvent("user_signed_in", { method })
  },

  userSignedOut(): void {
    trackEvent("user_signed_out")
  },

  accountDeleted(): void {
    trackEvent("account_deleted")
  },

  marketplaceOpened(): void {
    trackEvent("marketplace_opened")
  },

  marketplaceSearched(query: string): void {
    trackEvent("marketplace_searched", { query })
  },

  templateUpvoted(templateId: string): void {
    trackEvent("template_upvoted", { template_id: templateId })
  },

  helpChatOpened(): void {
    trackEvent("help_chat_opened")
  },

  helpChatSent(charCount: number): void {
    trackEvent("help_chat_sent", { char_count: charCount })
  },

  codeBlockExecuted(language: string): void {
    trackEvent("code_block_executed", { language })
  },

  codeBlockRunResult(language: string, result: { exitCode: number | null; timedOut: boolean; durationMs: number; artifacts: number; outputLines: number }): void {
    trackEvent("code_block_run_result", {
      language,
      exit_code: result.exitCode,
      timed_out: result.timedOut,
      duration_ms: result.durationMs,
      artifact_count: result.artifacts,
      output_lines: result.outputLines,
    })
  },

  offlineDetected(): void {
    trackEvent("offline_detected")
  },

  rateLimited(actionType: string): void {
    trackEvent("rate_limited", { action_type: actionType })
  },

  saveConflict(): void {
    trackEvent("save_conflict")
  },

  errorSeenByUser(errorType: string): void {
    trackEvent("error_seen_by_user", { error_type: errorType })
  },

  autoTitleGenerated(): void {
    trackEvent("auto_title_generated")
  },

  tourStarted(): void {
    trackEvent("tour_started")
  },

  tourCompleted(): void {
    trackEvent("tour_completed")
  },

  tourSkipped(): void {
    trackEvent("tour_skipped")
  },
}
