import { anonymousEvent } from "@/lib/analytics-privacy"
import { logger } from "@/lib/client-logger"

type PostHog = typeof import("posthog-js").default
let posthogPromise: Promise<PostHog> | null = null

function loadPostHog(): Promise<PostHog> {
  return posthogPromise ??= import("posthog-js").then((module) => module.default)
}

function withPostHog(action: (posthog: PostHog) => void): void {
  void loadPostHog().then(action).catch((error) => {
    logger.warn("[Analytics] posthog load failed", { error: String(error) })
  })
}

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST
const APP_ENV = import.meta.env.VITE_APP_ENV || "development"

/**
 * Anonymous analytics. In the app, events go under the install id the CLI
 * passes in (no person profiles, no session recording, nothing stored in the
 * browser); on the website, under PostHog's anonymous id.
 */
export function initAnalytics(options: { distinctId?: string; properties?: Record<string, unknown> } = {}): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        person_profiles: "never",
        capture_pageview: false,
        capture_pageleave: true,
        respect_dnt: true,
        // Only the page views and named events below: nothing PostHog could
        // capture on its own (clicks, element text, recordings, performance
        // timings, errors) and nothing it would load from its servers.
        autocapture: false,
        rageclick: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        capture_performance: false,
        capture_exceptions: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_web_experiments: true,
        disable_conversations: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        mask_all_text: true,
        mask_all_element_attributes: true,
        save_referrer: false,
        before_send: anonymousEvent,
        // No cookies: the website keeps PostHog's random id in local storage, the app keeps nothing.
        persistence: "localStorage",
        ...(options.distinctId ? { bootstrap: { distinctID: options.distinctId }, persistence: "memory" as const } : {}),
      })
      if (options.properties) posthog.register(options.properties)
    } catch (error) {
      logger.warn("[Analytics] init failed", { error: String(error) })
    }
  })
}

/** Stop (or resume) sending events from this page, e.g. when Settings switches analytics off. */
export function setAnalyticsCapturing(enabled: boolean): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { if (enabled) posthog.opt_in_capturing(); else posthog.opt_out_capturing() }
    catch (error) { logger.warn("[Analytics] failed to change capturing", { error: String(error) }) }
  })
}

export function capturePageView(): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture("$pageview") }
    catch (error) { logger.warn("[Analytics] failed to capture pageview", { error: String(error) }) }
  })
}

// With capture_pageview: false PostHog never instruments SPA route changes, so
// it would never emit $pageleave on in-app navigation (only on pagehide).
// Fire it manually for the route being left, passing the left URL explicitly
// since window.location has already moved on by the time this runs.
export function capturePageLeave(url?: string): void {
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture("$pageleave", url ? { $current_url: url } : {}) }
    catch (error) { logger.warn("[Analytics] failed to capture pageleave", { error: String(error) }) }
  })
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (import.meta.env.DEV) {
    logger.debug(`[Analytics] ${event}`, properties ?? undefined)
  }
  if (!POSTHOG_KEY) return
  withPostHog((posthog) => {
    try { posthog.capture(event, { ...properties, environment: APP_ENV }) }
    catch (error) { logger.warn(`[Analytics] failed to capture ${event}`, { error: String(error) }) }
  })
}

export interface CompileFailureInfo {
  durationMs?: number
  message?: string
  errorCount?: number
  initWaitMs?: number
  engineWasReady?: boolean
}

export const Analytics = {
  draftCreated(template: string): void {
    trackEvent("draft_created", { template })
  },

  draftDeleted(): void {
    trackEvent("draft_deleted")
  },

  draftRenamed(): void {
    trackEvent("draft_renamed")
  },

  manualSave(nodeCount: number): void {
    trackEvent("manual_save", { node_count: nodeCount })
  },

  compileStarted(): void {
    trackEvent("compile_started")
  },

  compileSucceeded(durationMs: number): void {
    trackEvent("compile_succeeded", { duration_ms: durationMs })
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

  exportBlock(format: "png" | "svg", blockType: string): void {
    trackEvent("export_block", { format, block_type: blockType })
  },

  inlineAiAction(action: string): void {
    trackEvent("inline_ai_action", { action })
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

  fileImported(fileType: string, nodeCount: number, metadata?: {
    pageCount?: number
    warningCount?: number
    durationMs?: number
    partial?: boolean
    localOcr?: boolean
  }): void {
    trackEvent("file_imported", {
      file_type: fileType,
      node_count: nodeCount,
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
