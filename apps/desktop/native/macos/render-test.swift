// CI check for the Quick Look extensions' reader: renders a document and checks what the preview shows.
//   swiftc -parse-as-library UnderleafDocument.swift render-test.swift -o render-test && ./render-test doc.underleaf [expected…]
import Foundation

@main
struct RenderTest {
  static func fail(_ message: String) {
    FileHandle.standardError.write(Data("\(message)\n".utf8))
  }

  static func main() {
    let arguments = CommandLine.arguments
    guard arguments.count >= 2 else {
      fail("usage: render-test <file.underleaf> [expected text…]")
      exit(2)
    }
    do {
      let document = try UnderleafDocument(data: try Data(contentsOf: URL(fileURLWithPath: arguments[1])))
      let html = document.html()
      var failed = false
      for expected in arguments.dropFirst(2) where !html.contains(expected) {
        fail("preview is missing: \(expected)")
        failed = true
      }
      if document.lines().isEmpty {
        fail("no lines for the thumbnail")
        failed = true
      }
      print("title: \(document.title), lines: \(document.lines().count), html: \(html.count) bytes")
      exit(failed ? 1 : 0)
    } catch {
      fail("\(error)")
      exit(1)
    }
  }
}
