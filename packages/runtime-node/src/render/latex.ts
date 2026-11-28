import JSZip from "jszip"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { serializeLatex } from "@underleaf/document-export/latex"
import type { PreparedMediaAsset } from "./media"

const UTF8 = new TextEncoder()
const DETERMINISTIC_DATE = new Date("2000-01-01T00:00:00.000Z")

/**
 * LaTeX source for a document as one zip: `main.tex`, `references.bib` when the
 * document has a bibliography, and `figures/` with every image the `.tex`
 * includes (uploaded images, charts, diagrams and drawings, as PNG or JPEG).
 * Keeping it to one artifact lets jobs, `--out` and MCP `out` work as for every other format.
 */
export async function renderLatexZip(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
): Promise<{ bytes: Uint8Array; diagnostics: Diagnostic[] }> {
  const result = serializeLatex({
    title: document.title,
    content: document.content,
    publishing: document.publishing,
    variables: document.variables,
    media: assets.map((asset) => ({ nodeId: asset.nodeId, extension: asset.extension })),
  })
  const zip = new JSZip()
  zip.file("main.tex", UTF8.encode(result.tex), { date: DETERMINISTIC_DATE })
  if (result.bib) zip.file("references.bib", UTF8.encode(result.bib), { date: DETERMINISTIC_DATE })
  const byNode = new Map(assets.map((asset) => [asset.nodeId, asset]))
  for (const { nodeId, path } of result.assets) {
    const asset = byNode.get(nodeId)
    if (asset) zip.file(path, asset.bytes, { date: DETERMINISTIC_DATE, createFolders: false })
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 }, streamFiles: true })
  return { bytes, diagnostics: result.diagnostics.map(({ code, severity, message, path }) => ({ code, severity, message, ...(path ? { path } : {}) })) }
}
