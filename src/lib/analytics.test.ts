import { describe, it, expect, vi, beforeEach } from "vitest"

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
  })

  describe("stopSessionRecording", () => {
    it("calls stopSessionRecording on posthog", () => {
      stopSessionRecording()
      expect(mockPosthog.stopSessionRecording).toHaveBeenCalled()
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

    it("compileFailed captures correct event", () => {
      Analytics.compileFailed("syntax_error", 500)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_failed", { error_type: "syntax_error", duration_ms: 500, ...ENV })
    })

    it("exportPdf captures correct event", () => {
      Analytics.exportPdf()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_pdf", ENV)
    })

    it("exportDocx captures correct event", () => {
      Analytics.exportDocx()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_docx", ENV)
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
  })
})
