import { describe, it, expect, vi, beforeEach } from "vitest"

const { mockPosthog } = vi.hoisted(() => ({
  mockPosthog: {
    init: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}))

vi.mock("posthog-js", () => ({
  default: mockPosthog,
}))

import {
  initAnalytics,
  capturePageView,
  startSessionRecording,
  identifyUser,
  trackEvent,
  Analytics,
} from "./analytics"

describe("analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("initAnalytics", () => {
    it("initializes posthog with key and host", () => {
      initAnalytics("user_123")
      expect(mockPosthog.init).toHaveBeenCalled()
      const [key, opts] = mockPosthog.init.mock.calls[0]
      expect(key).toBeTruthy()
      expect(opts.api_host).toBeTruthy()
    })

    it("identifies user in loaded callback", () => {
      initAnalytics("user_123")
      const opts = mockPosthog.init.mock.calls[0][1]
      opts.loaded()
      expect(mockPosthog.identify).toHaveBeenCalledWith("user_123")
    })
  })

  describe("capturePageView", () => {
    it("captures $pageview event", () => {
      capturePageView()
      expect(mockPosthog.capture).toHaveBeenCalledWith("$pageview")
    })
  })

  describe("startSessionRecording", () => {
    it("calls startSessionRecording on posthog", () => {
      startSessionRecording()
      expect(mockPosthog.startSessionRecording).toHaveBeenCalled()
    })
  })

  describe("identifyUser", () => {
    it("identifies user with properties", () => {
      identifyUser("u1", { plan: "premium" })
      expect(mockPosthog.identify).toHaveBeenCalledWith("u1", { plan: "premium" })
    })

    it("identifies user without properties", () => {
      identifyUser("u1")
      expect(mockPosthog.identify).toHaveBeenCalledWith("u1", undefined)
    })
  })

  describe("trackEvent", () => {
    it("captures event with properties", () => {
      trackEvent("test_event", { key: "val" })
      expect(mockPosthog.capture).toHaveBeenCalledWith("test_event", { key: "val" })
    })

    it("captures event without properties", () => {
      trackEvent("test_event")
      expect(mockPosthog.capture).toHaveBeenCalledWith("test_event", undefined)
    })
  })

  describe("Analytics methods", () => {
    it("blockAdded captures correct event", () => {
      Analytics.blockAdded("section", 5)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_added", { block_type: "section", block_count: 5 })
    })

    it("blockRemoved captures correct event", () => {
      Analytics.blockRemoved("code", 3)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_removed", { block_type: "code", block_count: 3 })
    })

    it("blockReordered captures correct event", () => {
      Analytics.blockReordered(10)
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_reordered", { block_count: 10 })
    })

    it("blockUpdated captures correct event", () => {
      Analytics.blockUpdated("image")
      expect(mockPosthog.capture).toHaveBeenCalledWith("block_updated", { block_type: "image" })
    })

    it("draftCreated captures correct event", () => {
      Analytics.draftCreated("blank")
      expect(mockPosthog.capture).toHaveBeenCalledWith("draft_created", { template: "blank" })
    })

    it("draftDeleted captures correct event", () => {
      Analytics.draftDeleted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_deleted", undefined)
    })

    it("compileStarted captures correct event", () => {
      Analytics.compileStarted()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_started", undefined)
    })

    it("compileSucceeded captures correct event", () => {
      Analytics.compileSucceeded(1500)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_succeeded", { duration_ms: 1500 })
    })

    it("compileFailed captures correct event", () => {
      Analytics.compileFailed("syntax_error", 500)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "compile_failed", { error_type: "syntax_error", duration_ms: 500 })
    })

    it("exportPdf captures correct event", () => {
      Analytics.exportPdf()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_pdf", undefined)
    })

    it("exportDocx captures correct event", () => {
      Analytics.exportDocx()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "export_docx", undefined)
    })

    it("chatOpened captures correct event", () => {
      Analytics.chatOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "chat_opened", undefined)
    })

    it("chatMessageSent captures correct event", () => {
      Analytics.chatMessageSent(120)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "chat_message_sent", { char_count: 120 })
    })

    it("agentToolUsed captures correct event", () => {
      Analytics.agentToolUsed("setBlocks")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "agent_tool_used", { tool_name: "setBlocks" })
    })

    it("templateSelected captures correct event", () => {
      Analytics.templateSelected("tpl_1")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_selected", { template_id: "tpl_1" })
    })

    it("templateSaved captures correct event", () => {
      Analytics.templateSaved("tpl_1")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_saved", { template_id: "tpl_1" })
    })

    it("undo captures correct event", () => {
      Analytics.undo()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "undo", undefined)
    })

    it("redo captures correct event", () => {
      Analytics.redo()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "redo", undefined)
    })

    it("imageUploaded captures correct event", () => {
      Analytics.imageUploaded()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "image_uploaded", undefined)
    })

    it("themeChanged captures correct event", () => {
      Analytics.themeChanged("dark")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "theme_changed", { theme: "dark" })
    })

    it("keyboardShortcut captures correct event", () => {
      Analytics.keyboardShortcut("ctrl+s")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "keyboard_shortcut", { shortcut: "ctrl+s" })
    })

    it("previewOpened captures correct event", () => {
      Analytics.previewOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_opened", undefined)
    })

    it("previewClosed captures correct event", () => {
      Analytics.previewClosed()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "preview_closed", undefined)
    })

    it("sourceViewToggled captures correct event", () => {
      Analytics.sourceViewToggled(true)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "source_view_toggled", { enabled: true })
    })

    it("fileImported captures correct event", () => {
      Analytics.fileImported("markdown", 10)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "file_imported", { file_type: "markdown", block_count: 10 })
    })

    it("templateChanged captures correct event", () => {
      Analytics.templateChanged("tpl_2")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "template_changed", { template_id: "tpl_2" })
    })

    it("pdfOptionChanged captures correct event", () => {
      Analytics.pdfOptionChanged("margin", "compact")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "pdf_option_changed", { option: "margin", value: "compact" })
    })

    it("draftSwitched captures correct event", () => {
      Analytics.draftSwitched()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_switched", undefined)
    })

    it("versionHistoryOpened captures correct event", () => {
      Analytics.versionHistoryOpened()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "version_history_opened", undefined)
    })

    it("versionRestored captures correct event", () => {
      Analytics.versionRestored(3)
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "version_restored", { version_count: 3 })
    })

    it("aiFixRequested captures correct event", () => {
      Analytics.aiFixRequested()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "ai_fix_requested", undefined)
    })

    it("signInClicked captures correct event", () => {
      Analytics.signInClicked("landing")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "sign_in_clicked", { location: "landing" })
    })

    it("upgradeDialogViewed captures correct event", () => {
      Analytics.upgradeDialogViewed("limit")
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "upgrade_dialog_viewed", { reason: "limit" })
    })

    it("upgradeClicked captures correct event", () => {
      Analytics.upgradeClicked()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "upgrade_clicked", undefined)
    })

    it("downloadLimitHit captures correct event", () => {
      Analytics.downloadLimitHit()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "download_limit_hit", undefined)
    })

    it("draftLimitHit captures correct event", () => {
      Analytics.draftLimitHit()
      expect(mockPosthog.capture).toHaveBeenNthCalledWith(1, "draft_limit_hit", undefined)
    })
  })
})
