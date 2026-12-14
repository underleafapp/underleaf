// CI check for the Quick Look extensions' reader: renders a document and checks what the preview shows.
//   swiftc UnderleafDocument.swift render-test.swift -o render-test && ./render-test doc.underleaf
import Foundation

let arguments = CommandLine.arguments
guard arguments.count >= 2 else { FileHandle.standardError.write("usage: render-test <file.underleaf> [expected text…]\n".data(using: .utf8)!); exit(2) }
do {
  let document = try UnderleafDocument(data: try Data(contentsOf: URL(fileURLWithPath: arguments[1])))
  let html = document.html()
  var failed = false
  for expected in arguments.dropFirst(2) where !html.contains(expected) {
    FileHandle.standardError.write("preview is missing: \(expected)\n".data(using: .utf8)!)
    failed = true
  }
  if document.lines().isEmpty { FileHandle.standardError.write("no lines for the thumbnail\n".data(using: .utf8)!); failed = true }
  print("title: \(document.title)\nlines: \(document.lines().count)\nhtml: \(html.count) bytes")
  exit(failed ? 1 : 0)
} catch {
  FileHandle.standardError.write("\(error)\n".data(using: .utf8)!)
  exit(1)
}
