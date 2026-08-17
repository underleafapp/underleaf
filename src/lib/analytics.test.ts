import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.hoisted(() => {
  process.env.VITE_APP_ENV = "development"
})

const { mockPosthog } = vi.hoisted(() => ({
  mockPosthog: {
    init: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  },
}))

vi.mock("posthog-js", () => ({
  default: mockPosthog,
}))

import {
  identifyUser,
  initAnalytics,
  capturePageView,
  capturePageLeave,
  startSessionRecording,
  stopSessionRecording,
  trackEvent,
  Analytics,
} from "./analytics"

const ENV = { environment: "development" }

describe("analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("initAnalytics", () => {
    it("initializes posthog with key and host", () => {
      initAnalytics()
      expect(mockPosthog.init).toHaveBeenCalled()
      const [key, opts] = mockPosthog.init.mock.calls[0]
      expect(key).toBeTruthy()
      expect(opts.api_host).toBeTruthy()
    })

    it("enables pageleave while keeping pageview capture manual", () => {
      initAnalytics()
      const opts = mockPosthog.init.mock.calls[0][1]
      expect(opts.capture_pageview).toBe(false)
      expect(opts.capture_pageleave).toBe(true)
      expect(opts.autocapture).toBe(false)
      expect(opts.person_profiles).toBe("identified_only")
    })

    it("does not throw when posthog.init fails", () => {
      mockPosthog.init.mockImplementationOnce(() => {
        throw new Error("init boom")
      })
      expect(() => initAnalytics()).not.toThrow()
    })
  })

  describe("capturePageView", () => {
    it("captures $pageview event", () => {
      capturePageView()
      expect(mockPosthog.capture).toHaveBeenCalledWith("$pageview")
    })

    it("does not throw when capture fails", () => {
      mockPosthog.capture.mockImplementationOnce(() => {
        throw new Error("capture boom")
      })
      expect(() => capturePageView()).not.toThrow()
    })
  })

  describe("capturePageLeave", () => {
    it("captures $pageleave with the url being left", () => {
      capturePageLeave("https://example.com/editor/doc-1")
      expect(mockPosthog.capture).toHaveBeenCalledWith("$pageleave", { $current_url: "https://example.com/editor/doc-1" })
    })

    it("captures $pageleave without an explicit url", () => {
      capturePageLeave()
      expect(mockPosthog.capture).toHaveBeenCalledWith("$pageleave", {})
    })

    it("does not throw when capture fails", () => {
      mockPosthog.capture.mockImplementationOnce(() => {
        throw new Error("capture boom")
      })
      expect(() => capturePageLeave()).not.toThrow()
    })
  })

  describe("startSessionRecording", () => {
    it("calls startSessionRecording on posthog", () => {
      startSessionRecording()
      expect(mockPosthog.startSessionRecording).toHaveBeenCalled()
    })

    it("does not throw when startSessionRecording fails", () => {
      mockPosthog.startSessionRecording.mockImplementationOnce(() => {
        throw new Error("start boom")
      })
      expect(() => startSessionRecording()).not.toThrow()
    })
  })

  describe("stopSessionRecording", () => {
    it("calls stopSessionRecording on posthog", () => {
      stopSessionRecording()
      expect(mockPosthog.stopSessionRecording).toHaveBeenCalled()
    })

    it("does not throw when stopSessionRecording fails", () => {
      mockPosthog.stopSessionRecording.mockImplementationOnce(() => {
        throw new Error("stop boom")
      })
      expect(() => stopSessionRecording()).not.toThrow()
    })
  })

  describe("identifyUser", () => {
    it("identifies user with properties", () => {
      identifyUser("u1", { plan: "premium" })
      expect(mockPosthog.identify).toHaveBeenCalledWith("u1", { plan: "premium", ...ENV })
    })

    it("identifies user without properties", () => {
      identifyUser("u1")
      expect(mockPosthog.identify).toHaveBeenCalledWith("u1", ENV)
    })

    it("does not throw when identify fails", () => {
      mockPosthog.identify.mockImplementationOnce(() => {
        throw new Error("identify boom")
      })
      expect(() => identifyUser("u1")).not.toThrow()
    })
  })

  describe("trackEvent", () => {
    it("captures event with properties", () => {
      trackEvent("test_event", { key: "val" })
      expect(mockPosthog.capture).toHaveBeenCalledWith("test_event", { key: "val", ...ENV })
    })

    it("captures event without properties", () => {
      trackEvent("test_event")
      expect(mockPosthog.capture).toHaveBeenCalledWith("test_event", ENV)
    })

    it("does not throw when capture fails", () => {
      mockPosthog.capture.mockImplementationOnce(() => {
        throw new Error("capture boom")
      })
      expect(() => trackEvent("test_event")).not.toThrow()
    })
  })

  describe("Analytics methods", () => {
    it("blockAdded captures correct event", () => {
      Analytics.blockAdded("section", 5)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_added", { block_type: "section", block_count: 5, ...ENV })
    })

    it("blockRemoved captures correct event", () => {
      Analytics.blockRemoved("code", 3)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_removed", { block_type: "code", block_count: 3, ...ENV })
    })

    it("blockReordered captures correct event", () => {
      Analytics.blockReordered(10)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_reordered", { block_count: 10, ...ENV })
    })

    it("draftCreated captures correct event", () => {
      Analytics.draftCreated("blank")
      expect(mockPosthog.capture).toHaveBeenCalledWith("draft_created", { template: "blank", ...ENV })
    })

    it("draftDeleted captures correct event", () => {
      Analytics.draftDeleted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_deleted", ENV)
    })

    it("compileStarted captures correct event", () => {
      Analytics.compileStarted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_started", ENV)
    })

    it("compileSucceeded captures correct event", () => {
      Analytics.compileSucceeded(1500)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_succeeded", { duration_ms: 1500, ...ENV })
    })

    it("compileFailed captures error type and details", () => {
      Analytics.compileFailed("typst", { durationMs: 500, message: "expected semicolon", errorCount: 2 })
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_failed", {
        error_type: "typst",
        duration_ms: 500,
        error_message: "expected semicolon",
        error_count: 2,
        ...ENV,
      })
    })

    it("compileFailed omits missing details", () => {
      Analytics.compileFailed("Unknown")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_failed", { error_type: "Unknown", ...ENV })
    })

    it("exportPdf captures correct event", () => {
      Analytics.exportPdf()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_pdf", ENV)
    })

    it("exportDocx captures correct event", () => {
      Analytics.exportDocx()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_docx", ENV)
    })

    it("exportBlock captures format and block type", () => {
      Analytics.exportBlock("png", "mermaid")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_block", { format: "png", block_type: "mermaid", ...ENV })
    })

    it("exportMarkdown captures correct event", () => {
      Analytics.exportMarkdown()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_markdown", ENV)
    })

    it("exportHtml captures correct event", () => {
      Analytics.exportHtml()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_html", ENV)
    })

    it("chatMessageSent captures correct event", () => {
      Analytics.chatMessageSent(120)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "chat_message_sent", { char_count: 120, ...ENV })
    })

    it("agentToolUsed captures correct event", () => {
      Analytics.agentToolUsed("setBlocks")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_tool_used", { tool_name: "setBlocks", ...ENV })
    })

    it("templateSelected captures correct event", () => {
      Analytics.templateSelected("tpl_1")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_selected", { template_id: "tpl_1", ...ENV })
    })

    it("templateSaved captures correct event", () => {
      Analytics.templateSaved("tpl_1")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_saved", { template_id: "tpl_1", ...ENV })
    })

    it("undo captures correct event", () => {
      Analytics.undo()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "undo", ENV)
    })

    it("redo captures correct event", () => {
      Analytics.redo()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "redo", ENV)
    })

    it("imageUploaded captures correct event", () => {
      Analytics.imageUploaded()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "image_uploaded", ENV)
    })

    it("themeChanged captures correct event", () => {
      Analytics.themeChanged("dark")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "theme_changed", { theme: "dark", ...ENV })
    })

    it("keyboardShortcut captures correct event", () => {
      Analytics.keyboardShortcut("ctrl+s")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "keyboard_shortcut", { shortcut: "ctrl+s", ...ENV })
    })

    it("previewOpened captures correct event", () => {
      Analytics.previewOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_opened", ENV)
    })

    it("previewClosed captures correct event", () => {
      Analytics.previewClosed()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_closed", ENV)
    })

    it("sourceViewToggled captures correct event", () => {
      Analytics.sourceViewToggled(true)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "source_view_toggled", { enabled: true, ...ENV })
    })

    it("fileImported captures correct event", () => {
      Analytics.fileImported("markdown", 10)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "file_imported", { file_type: "markdown", block_count: 10, ...ENV })
    })

    it("templateChanged captures correct event", () => {
      Analytics.templateChanged("tpl_2")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_changed", { template_id: "tpl_2", ...ENV })
    })

    it("pdfOptionChanged captures correct event", () => {
      Analytics.pdfOptionChanged("margin", "compact")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "pdf_option_changed", { option: "margin", value: "compact", ...ENV })
    })

    it("draftSwitched captures correct event", () => {
      Analytics.draftSwitched()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_switched", ENV)
    })

    it("versionHistoryOpened captures correct event", () => {
      Analytics.versionHistoryOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "version_history_opened", ENV)
    })

    it("versionRestored captures correct event", () => {
      Analytics.versionRestored(3)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "version_restored", { version_count: 3, ...ENV })
    })

    it("aiFixRequested captures correct event", () => {
      Analytics.aiFixRequested()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "ai_fix_requested", ENV)
    })

    it("upgradeDialogViewed captures correct event", () => {
      Analytics.upgradeDialogViewed("limit")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "upgrade_dialog_viewed", { reason: "limit", ...ENV })
    })

    it("upgradeClicked captures correct event", () => {
      Analytics.upgradeClicked()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "upgrade_clicked", ENV)
    })

    it("downloadSignInRequired captures correct event", () => {
      Analytics.downloadSignInRequired()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "download_signin_required", ENV)
    })

    it("draftLimitHit captures correct event", () => {
      Analytics.draftLimitHit()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_limit_hit", ENV)
    })

    it("blockContentEdited captures correct event", () => {
      Analytics.blockContentEdited("code", 42)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "block_content_edited", { block_type: "code", char_count: 42, ...ENV })
    })

    it("blockToggled captures correct event", () => {
      Analytics.blockToggled("section", false)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "block_toggled", { block_type: "section", enabled: false, ...ENV })
    })

    it("manualSave captures correct event", () => {
      Analytics.manualSave(5)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "manual_save", { block_count: 5, ...ENV })
    })

    it("draftRenamed captures correct event", () => {
      Analytics.draftRenamed()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_renamed", ENV)
    })

    it("agentTabOpened captures correct event", () => {
      Analytics.agentTabOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_tab_opened", ENV)
    })

    it("agentTabClosed captures correct event", () => {
      Analytics.agentTabClosed()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_tab_closed", ENV)
    })

    it("agentChangesAccepted captures correct event", () => {
      Analytics.agentChangesAccepted(3)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_changes_accepted", { block_count: 3, ...ENV })
    })

    it("agentChangesRejected captures correct event", () => {
      Analytics.agentChangesRejected(3)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_changes_rejected", { block_count: 3, ...ENV })
    })

    it("inlineAiAction captures correct event", () => {
      Analytics.inlineAiAction("complete")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "inline_ai_action", { action: "complete", ...ENV })
    })

    it("templatePickerOpened captures correct event", () => {
      Analytics.templatePickerOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_picker_opened", ENV)
    })

    it("previewFullSizeOpened captures correct event", () => {
      Analytics.previewFullSizeOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_full_size_opened", ENV)
    })

    it("previewFullSizeDownloaded captures correct event", () => {
      Analytics.previewFullSizeDownloaded()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_full_size_downloaded", ENV)
    })

    it("userSignedIn captures correct event", () => {
      Analytics.userSignedIn("google")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "user_signed_in", { method: "google", ...ENV })
    })

    it("userSignedOut captures correct event", () => {
      Analytics.userSignedOut()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "user_signed_out", ENV)
    })

    it("accountDeleted captures correct event", () => {
      Analytics.accountDeleted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "account_deleted", ENV)
    })

    it("marketplaceOpened captures correct event", () => {
      Analytics.marketplaceOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "marketplace_opened", ENV)
    })

    it("marketplaceSearched captures correct event", () => {
      Analytics.marketplaceSearched("resume")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "marketplace_searched", { query: "resume", ...ENV })
    })

    it("templateUpvoted captures correct event", () => {
      Analytics.templateUpvoted("tpl-1")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_upvoted", { template_id: "tpl-1", ...ENV })
    })

    it("helpChatOpened captures correct event", () => {
      Analytics.helpChatOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "help_chat_opened", ENV)
    })

    it("helpChatSent captures correct event", () => {
      Analytics.helpChatSent(12)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "help_chat_sent", { char_count: 12, ...ENV })
    })

    it("codeBlockExecuted captures correct event", () => {
      Analytics.codeBlockExecuted("python")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "code_block_executed", { language: "python", ...ENV })
    })

    it("codeBlockRunResult captures correct event", () => {
      Analytics.codeBlockRunResult("python", { exitCode: 0, timedOut: false, durationMs: 412, artifacts: 2, outputLines: 14 })
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "code_block_run_result", {
        language: "python",
        exit_code: 0,
        timed_out: false,
        duration_ms: 412,
        artifact_count: 2,
        output_lines: 14,
        ...ENV,
      })
    })

    it("offlineDetected captures correct event", () => {
      Analytics.offlineDetected()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "offline_detected", ENV)
    })

    it("rateLimited captures correct event", () => {
      Analytics.rateLimited("agent")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "rate_limited", { action_type: "agent", ...ENV })
    })

    it("saveConflict captures correct event", () => {
      Analytics.saveConflict()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "save_conflict", ENV)
    })

    it("errorSeenByUser captures correct event", () => {
      Analytics.errorSeenByUser("compile")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "error_seen_by_user", { error_type: "compile", ...ENV })
    })

    it("autoTitleGenerated captures correct event", () => {
      Analytics.autoTitleGenerated()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "auto_title_generated", ENV)
    })

    it("tourStarted captures correct event", () => {
      Analytics.tourStarted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "tour_started", ENV)
    })

    it("tourCompleted captures correct event", () => {
      Analytics.tourCompleted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "tour_completed", ENV)
    })

    it("tourSkipped captures correct event", () => {
      Analytics.tourSkipped()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "tour_skipped", ENV)
    })
  })

  describe("without a PostHog key", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_POSTHOG_KEY", "")
    })

    afterEach(() => {
      vi.unstubAllEnvs()
    })

    async function loadWithoutKey() {
      vi.resetModules()
      const mod = await import("./analytics")
      return mod
    }

    it("initAnalytics does nothing without a key", async () => {
      const { initAnalytics } = await loadWithoutKey()
      initAnalytics()
      expect(mockPosthog.init).not.toHaveBeenCalled()
    })

    it("capturePageView does nothing without a key", async () => {
      const { capturePageView } = await loadWithoutKey()
      capturePageView()
      expect(mockPosthog.capture).not.toHaveBeenCalled()
    })

    it("capturePageLeave does nothing without a key", async () => {
      const { capturePageLeave } = await loadWithoutKey()
      capturePageLeave("https://example.com")
      expect(mockPosthog.capture).not.toHaveBeenCalled()
    })

    it("session recording calls are no-ops without a key", async () => {
      const { startSessionRecording, stopSessionRecording } = await loadWithoutKey()
      startSessionRecording()
      stopSessionRecording()
      expect(mockPosthog.startSessionRecording).not.toHaveBeenCalled()
      expect(mockPosthog.stopSessionRecording).not.toHaveBeenCalled()
    })

    it("identifyUser does nothing without a key", async () => {
      const { identifyUser } = await loadWithoutKey()
      identifyUser("u1")
      expect(mockPosthog.identify).not.toHaveBeenCalled()
    })

    it("trackEvent and Analytics methods are no-ops without a key", async () => {
      const { trackEvent, Analytics: NoKeyAnalytics } = await loadWithoutKey()
      trackEvent("test_event")
      NoKeyAnalytics.draftCreated("blank")
      NoKeyAnalytics.tourCompleted()
      expect(mockPosthog.capture).not.toHaveBeenCalled()
    })

    it("falls back to development as the environment label", async () => {
      vi.stubEnv("VITE_APP_ENV", "")
      vi.stubEnv("VITE_POSTHOG_KEY", "pk_test")
      vi.resetModules()
      const { identifyUser } = await import("./analytics")
      identifyUser("u1", { plan: "free" })
      expect(mockPosthog.identify).toHaveBeenCalledWith("u1", { plan: "free", environment: "development" })
    })
  })
})
