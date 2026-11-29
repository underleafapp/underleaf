import AppKit
import WebKit
import UniformTypeIdentifiers

// Underleaf.app: a native window around the editor that the underleaf
// engine (the installed CLI, see findEngine) serves on 127.0.0.1. Documents live in the app's own
// library (~/Library/Application Support/Underleaf/Documents); people bring
// them in and take them out as .uleaf files. The window has no visible title
// bar: the page draws to the top edge and the traffic lights sit in its header.

let headerHeight: CGFloat = 52
let trafficLightsX: CGFloat = 18

final class EngineProcess {
  private var process: Process?
  private var stdinPipe: Pipe?
  private(set) var url: URL?

  /// Starts underleaf open --root <library> and resolves its URL from the first line it prints.
  func start(root: URL, completion: @escaping (Result<URL, Error>) -> Void) {
    stop()
    // Apps opened from Finder get a bare PATH; agents (claude, codex) live on the login shell's.
    let shellPath = loginShellPath()
    guard let engine = findEngine(shellPath: shellPath) else {
      completion(.failure(AppError("Underleaf needs its command-line tool, which this Mac does not have. Install it with:\n\ncurl -fsSL https://underleaf.xyz/install.sh | sh"))); return
    }
    let process = Process()
    process.executableURL = engine
    process.arguments = ["open", "--root", root.path, "--no-launch"]
    var environment = ProcessInfo.processInfo.environment
    if let shellPath { environment["PATH"] = shellPath }
    environment["UNDERLEAF_EXIT_WITH_STDIN"] = "1"
    process.environment = environment
    process.currentDirectoryURL = root
    let output = Pipe(), input = Pipe()
    process.standardError = output
    process.standardOutput = output
    process.standardInput = input
    var buffer = ""
    var resolved = false
    output.fileHandleForReading.readabilityHandler = { handle in
      let data = handle.availableData
      guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { return }
      buffer += text
      if buffer.count > 16_000 { buffer = String(buffer.suffix(8_000)) }
      if !resolved, let range = buffer.range(of: #"http://127\.0\.0\.1:\d+/"#, options: .regularExpression), let url = URL(string: String(buffer[range])) {
        resolved = true
        self.url = url
        DispatchQueue.main.async { completion(.success(url)) }
      }
    }
    process.terminationHandler = { finished in
      output.fileHandleForReading.readabilityHandler = nil
      if !resolved {
        resolved = true
        let detail = buffer.split(separator: "\n").suffix(4).joined(separator: "\n")
        DispatchQueue.main.async { completion(.failure(AppError("Underleaf could not start (status \(finished.terminationStatus)).\n\n\(detail)"))) }
      }
    }
    do { try process.run() } catch { completion(.failure(error)); return }
    self.process = process
    self.stdinPipe = input
  }

  func stop() {
    guard let process, process.isRunning else { self.process = nil; return }
    try? stdinPipe?.fileHandleForWriting.close()
    process.terminate()
    self.process = nil
    self.url = nil
  }
}

struct AppError: LocalizedError {
  let message: String
  init(_ message: String) { self.message = message }
  var errorDescription: String? { message }
}

func loginShellPath() -> String? {
  let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
  let process = Process()
  process.executableURL = URL(fileURLWithPath: shell)
  process.arguments = ["-ilc", "printf '__UNDERLEAF_PATH__%s' \"$PATH\""]
  let output = Pipe()
  process.standardOutput = output
  process.standardError = FileHandle.nullDevice
  process.standardInput = FileHandle.nullDevice
  do { try process.run() } catch { return nil }
  let deadline = Date().addingTimeInterval(4)
  while process.isRunning && Date() < deadline { usleep(20_000) }
  if process.isRunning { process.terminate(); return nil }
  let text = String(data: output.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
  guard let range = text.range(of: "__UNDERLEAF_PATH__") else { return nil }
  let path = String(text[range.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
  return path.isEmpty ? nil : path
}

/// The underleaf executable the app runs as its engine: one bundled in the app
/// (development builds), else the one the install script put in ~/.underleaf/bin,
/// else whichever `underleaf` is first on the login shell's PATH. Using the
/// installed CLI keeps the app and `underleaf update` on the same version.
func findEngine(shellPath: String?) -> URL? {
  let files = FileManager.default
  var candidates: [String] = []
  if let bundled = Bundle.main.resourceURL?.appendingPathComponent("underleaf/bin/underleaf").path { candidates.append(bundled) }
  candidates.append(files.homeDirectoryForCurrentUser.appendingPathComponent(".underleaf/bin/underleaf").path)
  for directory in (shellPath ?? "").split(separator: ":") { candidates.append("\(directory)/underleaf") }
  return candidates.first { files.isExecutableFile(atPath: $0) }.map { URL(fileURLWithPath: $0) }
}

func libraryDirectory() -> URL {
  let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
  let library = support.appendingPathComponent("Underleaf/Documents", isDirectory: true)
  try? FileManager.default.createDirectory(at: library, withIntermediateDirectories: true)
  return library
}

/// Remembers the last mouse-down so a drag that starts on the page's header can move the window.
final class AppWebView: WKWebView {
  var lastMouseDown: NSEvent?
  override func mouseDown(with event: NSEvent) {
    lastMouseDown = event
    super.mouseDown(with: event)
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
  private var window: NSWindow!
  private var webView: AppWebView!
  private var printView: WKWebView?
  private let engine = EngineProcess()
  private let library = libraryDirectory()
  private var pendingImports: [URL] = []
  private var downloadDestinations: [ObjectIdentifier: URL] = [:]
  private var titleObservation: NSKeyValueObservation?

  func applicationDidFinishLaunching(_ notification: Notification) {
    buildMenu()
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .default()
    let controller = configuration.userContentController
    for name in ["underleafPrint", "underleafWindow"] { controller.add(self, name: name) }
    let marker = "window.__UNDERLEAF_APP__ = { version: 2, titlebar: { height: \(Int(headerHeight)), inset: 84 } }; document.documentElement && document.documentElement.classList.add('mac-app');"
    controller.addUserScript(WKUserScript(source: marker, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    configuration.preferences.setValue(true, forKey: "developerExtrasEnabled")
    webView = AppWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    webView.allowsBackForwardNavigationGestures = true
    webView.setValue(false, forKey: "drawsBackground")
    titleObservation = webView.observe(\.title, options: [.new]) { [weak self] _, _ in self?.updateTitle() }

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    window.titlebarAppearsTransparent = true
    window.titlebarSeparatorStyle = .none
    window.titleVisibility = .hidden
    window.backgroundColor = NSColor(name: nil) { appearance in
      let dark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
      return dark ? NSColor(srgbRed: 0.195, green: 0.195, blue: 0.195, alpha: 1.0) : NSColor(srgbRed: 0.972, green: 0.972, blue: 0.972, alpha: 1.0)
    }
    window.title = "Underleaf"
    window.contentView = webView
    window.delegate = self
    window.minSize = NSSize(width: 720, height: 480)
    window.setFrameAutosaveName("UnderleafMainWindow")
    if !window.setFrameUsingName("UnderleafMainWindow") { window.center() }
    window.makeKeyAndOrderFront(nil)
    layoutTrafficLights()
    NSApp.activate(ignoringOtherApps: true)
    startEngine()
  }

  // MARK: Title bar: traffic lights centred in the page's 52px header

  private func layoutTrafficLights() {
    guard let close = window.standardWindowButton(.closeButton), let container = close.superview?.superview else { return }
    if window.styleMask.contains(.fullScreen) { return }
    var frame = container.frame
    frame.size.height = headerHeight
    frame.origin.y = window.frame.height - headerHeight
    container.frame = frame
    // Keep the system's own spacing between the buttons (it differs across
    // macOS versions); only move the group as a whole.
    let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { window.standardWindowButton($0) }
    guard let first = buttons.first else { return }
    let shift = trafficLightsX - first.frame.origin.x
    for button in buttons {
      button.setFrameOrigin(NSPoint(x: button.frame.origin.x + shift, y: ((headerHeight - button.frame.height) / 2).rounded()))
    }
  }

  func windowDidResize(_ notification: Notification) { layoutTrafficLights() }
  func windowDidExitFullScreen(_ notification: Notification) { layoutTrafficLights() }
  func windowDidBecomeKey(_ notification: Notification) { layoutTrafficLights() }
  func windowDidResignKey(_ notification: Notification) { layoutTrafficLights() }
  func windowDidBecomeMain(_ notification: Notification) { layoutTrafficLights() }
  func windowDidResignMain(_ notification: Notification) { layoutTrafficLights() }

  func windowWillEnterFullScreen(_ notification: Notification) {
    webView.evaluateJavaScript("document.documentElement.classList.add('mac-fullscreen')")
  }
  func windowWillExitFullScreen(_ notification: Notification) {
    webView.evaluateJavaScript("document.documentElement.classList.remove('mac-fullscreen')")
  }

  // MARK: Engine

  private func startEngine() {
    showStatus("Opening Underleaf…")
    engine.start(root: library) { [weak self] result in
      guard let self else { return }
      switch result {
      case .success(let url):
        self.webView.load(URLRequest(url: url))
        let waiting = self.pendingImports
        self.pendingImports = []
        if let file = waiting.last { self.importFile(file) }
      case .failure(let error):
        self.showStatus("Underleaf could not start.")
        let alert = NSAlert()
        alert.messageText = "Underleaf could not start"
        alert.informativeText = error.localizedDescription
        alert.runModal()
      }
    }
  }

  private func showStatus(_ text: String) {
    let escaped = text.replacingOccurrences(of: "<", with: "&lt;")
    webView.loadHTMLString("<html><body style=\"font:13px -apple-system;color:#888;display:flex;height:100vh;margin:0;align-items:center;justify-content:center;background:transparent\">\(escaped)</body></html>", baseURL: nil)
  }

  // MARK: Documents: new, import (menu, Finder, drag onto the Dock icon), home

  @objc func newDocument(_ sender: Any?) {
    goHome(nil)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.webView.evaluateJavaScript("window.underleafHome && window.underleafHome.create()") }
  }

  @objc func importDocument(_ sender: Any?) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = false
    panel.canChooseDirectories = false
    panel.allowedContentTypes = [UTType(filenameExtension: "uleaf"), UTType(filenameExtension: "underleaf")].compactMap { $0 }
    panel.prompt = "Import"
    panel.message = "Choose a .uleaf document to add to Underleaf."
    panel.beginSheetModal(for: window) { result in
      if result == .OK, let file = panel.url { self.importFile(file) }
    }
  }

  @objc func goHome(_ sender: Any?) { if let url = engine.url { webView.load(URLRequest(url: url)) } }

  func application(_ application: NSApplication, open urls: [URL]) {
    let files = urls.filter { ["uleaf", "underleaf"].contains($0.pathExtension.lowercased()) }
    guard let file = files.last else { return }
    if engine.url == nil { pendingImports.append(file) } else { importFile(file) }
  }

  /// Adds a copy of a .uleaf file to the library and opens it.
  private func importFile(_ file: URL) {
    guard let base = engine.url, let data = try? Data(contentsOf: file) else {
      NSAlert(error: AppError("\(file.lastPathComponent) could not be read.")).beginSheetModal(for: window); return
    }
    var request = URLRequest(url: base.appendingPathComponent("api/local/import"))
    request.httpMethod = "POST"
    request.httpBody = data
    request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
    // The engine only accepts writes from its own pages; the app speaks for them.
    request.setValue(String(base.absoluteString.dropLast()), forHTTPHeaderField: "Origin")
    URLSession.shared.dataTask(with: request) { body, response, error in
      DispatchQueue.main.async {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 201, let path = json?["url"] as? String, let target = URL(string: path, relativeTo: base) {
          self.webView.load(URLRequest(url: target))
        } else {
          let alert = NSAlert()
          alert.messageText = "\(file.lastPathComponent) could not be imported"
          alert.informativeText = (json?["error"] as? String) ?? error?.localizedDescription ?? "Underleaf could not read this file."
          alert.beginSheetModal(for: self.window)
        }
      }
    }.resume()
  }

  // MARK: Window

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  func applicationWillTerminate(_ notification: Notification) { engine.stop() }

  private func updateTitle() {
    let page = (webView.title ?? "").trimmingCharacters(in: .whitespaces)
    let onHome = webView.url?.path == "/" || page.isEmpty || page.hasPrefix("Underleaf")
    // Hidden in the title bar, but used by Mission Control, the Window menu and the Dock.
    window.title = onHome ? "Underleaf" : page.replacingOccurrences(of: #"\s+[·|–-]\s+Underleaf$"#, with: "", options: .regularExpression)
  }

  // MARK: Navigation: the editor stays in the window; everything else opens in the browser

  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if navigationAction.shouldPerformDownload { decisionHandler(.download); return }
    guard let url = navigationAction.request.url else { decisionHandler(.allow); return }
    let local = url.host == "127.0.0.1" || url.host == "localhost" || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data"
    if !local && navigationAction.targetFrame?.isMainFrame != false && (url.scheme == "http" || url.scheme == "https" || url.scheme == "mailto") {
      NSWorkspace.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    let disposition = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
    decisionHandler(disposition.lowercased().hasPrefix("attachment") || !navigationResponse.canShowMIMEType ? .download : .allow)
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = navigationAction.request.url {
      if url.host == "127.0.0.1" { webView.load(navigationAction.request) } else { NSWorkspace.shared.open(url) }
    }
    return nil
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    updateTitle()
    if window.styleMask.contains(.fullScreen) { webView.evaluateJavaScript("document.documentElement.classList.add('mac-fullscreen')") }
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

  // MARK: Downloads (Export .uleaf, Word, Markdown…): ask where to save

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename
    panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
    panel.beginSheetModal(for: window) { result in
      guard result == .OK, let url = panel.url else { completionHandler(nil); return }
      try? FileManager.default.removeItem(at: url)
      self.downloadDestinations[ObjectIdentifier(download)] = url
      completionHandler(url)
    }
  }

  func downloadDidFinish(_ download: WKDownload) {
    if let url = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) { NSWorkspace.shared.activateFileViewerSelecting([url]) }
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
    NSAlert(error: error).beginSheetModal(for: window)
  }

  // MARK: Pickers and dialogs

  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let alert = NSAlert(); alert.messageText = message
    alert.beginSheetModal(for: window) { _ in completionHandler() }
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let alert = NSAlert(); alert.messageText = message
    alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
    alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }

  func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
    let alert = NSAlert(); alert.messageText = prompt
    let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24)); field.stringValue = defaultText ?? ""
    alert.accessoryView = field
    alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
    alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
  }

  // MARK: Messages from the page: print, move or zoom the window

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.name == "underleafWindow", let action = message.body as? String {
      if action == "drag", let event = webView.lastMouseDown { window.performDrag(with: event) }
      if action == "zoom" {
        // Respect the person's "double-click a window's title bar to" setting.
        let choice = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
        if choice == "Minimize" { window.performMiniaturize(nil) } else if choice != "None" { window.performZoom(nil) }
      }
      return
    }
    guard message.name == "underleafPrint", let body = message.body as? [String: Any], let html = body["html"] as? String else { return }
    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 1100))
    view.navigationDelegate = PrintLoader.shared
    PrintLoader.shared.onLoad = { [weak self] loaded in
      guard let self else { return }
      // Let fonts and pagination settle before printing.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.topMargin = 0; info.bottomMargin = 0; info.leftMargin = 0; info.rightMargin = 0
        info.isHorizontallyCentered = false; info.isVerticallyCentered = false
        let operation = loaded.printOperation(with: info)
        operation.view?.frame = loaded.bounds
        operation.jobTitle = (body["title"] as? String) ?? "Underleaf"
        operation.runModal(for: self.window, delegate: nil, didRun: nil, contextInfo: nil)
        self.printView = nil
      }
    }
    printView = view
    view.loadHTMLString(html, baseURL: engine.url)
  }

  // MARK: Menu

  private func buildMenu() {
    let main = NSMenu()
    func submenu(_ title: String, _ items: [NSMenuItem]) {
      let item = NSMenuItem(); let menu = NSMenu(title: title)
      items.forEach(menu.addItem); item.submenu = menu; main.addItem(item)
    }
    func item(_ title: String, _ action: Selector?, _ key: String, _ modifiers: NSEvent.ModifierFlags = .command) -> NSMenuItem {
      let entry = NSMenuItem(title: title, action: action, keyEquivalent: key); entry.keyEquivalentModifierMask = modifiers; return entry
    }
    submenu("Underleaf", [
      item("About Underleaf", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
      .separator(),
      item("Hide Underleaf", #selector(NSApplication.hide(_:)), "h"),
      item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
      .separator(),
      item("Quit Underleaf", #selector(NSApplication.terminate(_:)), "q"),
    ])
    submenu("File", [
      item("New Document", #selector(newDocument(_:)), "n"),
      item("Import…", #selector(importDocument(_:)), "o"),
      item("All Documents", #selector(goHome(_:)), "d", [.command, .shift]),
      .separator(),
      item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
    ])
    submenu("Edit", [
      item("Undo", Selector(("undo:")), "z"),
      item("Redo", Selector(("redo:")), "z", [.command, .shift]),
      .separator(),
      item("Cut", #selector(NSText.cut(_:)), "x"),
      item("Copy", #selector(NSText.copy(_:)), "c"),
      item("Paste", #selector(NSText.paste(_:)), "v"),
      item("Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift]),
      item("Select All", #selector(NSText.selectAll(_:)), "a"),
    ])
    submenu("View", [
      item("Reload", #selector(reload(_:)), "r"),
      item("Actual Size", #selector(zoomReset(_:)), "0"),
      item("Zoom In", #selector(zoomIn(_:)), "="),
      item("Zoom Out", #selector(zoomOut(_:)), "-"),
      .separator(),
      item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
    ])
    submenu("Window", [
      item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
      item("Zoom", #selector(NSWindow.performZoom(_:)), ""),
    ])
    NSApp.mainMenu = main
  }

  @objc func reload(_ sender: Any?) { webView.reload() }
  @objc func zoomReset(_ sender: Any?) { webView.pageZoom = 1 }
  @objc func zoomIn(_ sender: Any?) { webView.pageZoom = min(webView.pageZoom + 0.1, 2) }
  @objc func zoomOut(_ sender: Any?) { webView.pageZoom = max(webView.pageZoom - 0.1, 0.5) }
}

final class PrintLoader: NSObject, WKNavigationDelegate {
  static let shared = PrintLoader()
  var onLoad: ((WKWebView) -> Void)?
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { onLoad?(webView); onLoad = nil }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
