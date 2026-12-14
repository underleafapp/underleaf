// Quick Look thumbnail extension: Finder's icons and gallery show an Underleaf document as a small
// page with its title and first lines, instead of a generic icon.

import AppKit
import QuickLookThumbnailing

@objc(ThumbnailProvider)
final class ThumbnailProvider: QLThumbnailProvider {
  override func provideThumbnail(for request: QLFileThumbnailRequest, _ handler: @escaping (QLThumbnailReply?, Error?) -> Void) {
    let document: UnderleafDocument
    do {
      document = try UnderleafDocument(data: try Data(contentsOf: request.fileURL, options: .mappedIfSafe))
    } catch {
      handler(nil, error)
      return
    }
    // A portrait page (A4's proportions) that fits the size Finder asks for.
    let maximum = request.maximumSize
    let height = maximum.height
    let width = min(maximum.width, height / 1.414)
    let size = CGSize(width: width, height: width * 1.414)
    handler(QLThumbnailReply(contextSize: size, currentContextDrawing: { () -> Bool in
      ThumbnailProvider.draw(document, in: CGRect(origin: .zero, size: size))
      return true
    }), nil)
  }

  static func draw(_ document: UnderleafDocument, in rect: CGRect) {
    NSColor.white.setFill()
    rect.fill()
    let scale = rect.width / 200
    let margin = 16 * scale
    var y = rect.height - margin
    let width = rect.width - margin * 2
    func paragraph(_ text: String, font: NSFont, color: NSColor, maxLines: Int) {
      let style = NSMutableParagraphStyle()
      style.lineBreakMode = .byWordWrapping
      let attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: style]
      let string = NSAttributedString(string: text, attributes: attributes)
      let lineHeight = font.ascender - font.descender + font.leading
      let bounds = string.boundingRect(with: CGSize(width: width, height: lineHeight * CGFloat(maxLines)), options: [.usesLineFragmentOrigin])
      let height = min(bounds.height, lineHeight * CGFloat(maxLines))
      guard y - height > margin else { y = margin; return }
      string.draw(with: CGRect(x: margin, y: y - height, width: width, height: height), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine])
      y -= height + 4 * scale
    }
    if !document.title.isEmpty {
      paragraph(document.title, font: NSFont(name: "NewYork-Semibold", size: 15 * scale) ?? .boldSystemFont(ofSize: 15 * scale), color: .black, maxLines: 3)
      y -= 4 * scale
    }
    for line in document.lines() {
      if y <= margin { break }
      if line.heading {
        paragraph(line.text, font: .boldSystemFont(ofSize: 8.5 * scale), color: .black, maxLines: 2)
      } else {
        paragraph(line.text, font: .systemFont(ofSize: 7 * scale), color: NSColor(white: 0.3, alpha: 1), maxLines: 6)
      }
    }
  }
}
