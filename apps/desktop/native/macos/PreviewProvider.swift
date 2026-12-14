// Quick Look preview extension (data-based, macOS 12 and later): pressing Space on an Underleaf
// document in Finder shows its text as a page, without opening the app.

import Foundation
import QuickLookUI
import UniformTypeIdentifiers

@objc(PreviewProvider)
final class PreviewProvider: QLPreviewProvider, QLPreviewingController {
  func providePreview(for request: QLFilePreviewRequest) async throws -> QLPreviewReply {
    let data = try Data(contentsOf: request.fileURL, options: .mappedIfSafe)
    let document = try UnderleafDocument(data: data)
    let html = Data(document.html().utf8)
    let reply = QLPreviewReply(dataOfContentType: .html, contentSize: CGSize(width: 820, height: 1060)) { _ in html }
    reply.stringEncoding = .utf8
    if !document.title.isEmpty { reply.title = document.title }
    return reply
  }
}
