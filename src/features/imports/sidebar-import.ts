import {
  saveDocumentV2,
  saveLocalDocumentV2,
} from "@/editor/document/storage"
import { toIsoTimestamp, type UnderleafDocument } from "@/editor/document/schema"
import { importModelToPlateValue } from "@/lib/import-model-to-plate"
import { releaseImportPreviews } from "@/lib/import-model"
import { genDraftId } from "@/lib/utils"
import { embedTransientDocumentAssets } from "@/lib/durable-document-assets"
import { importFileWithRegistry, type ImportRegistryOptions } from "./import-registry"
import { commitImportReview } from "./import-pipeline"

export async function importSidebarFile(file: File, options: ImportRegistryOptions): Promise<string> {
  const imported = await importFileWithRegistry(file, options)
  if (imported.kind === "draft") return imported.draftId

  if (imported.pipeline) {
    return (await commitImportReview(imported.pipeline, imported.result.items, {
      desktop: options.desktop,
      insertPageBreaks: imported.metadata.insertPageBreaks,
    })).draftId
  }

  const source = imported.result
  const nodes = importModelToPlateValue(source.items, { insertPageBreaks: imported.format === "pdf" })
  const content = nodes.length > 0 ? nodes : [{ id: crypto.randomUUID(), type: "p", children: [{ text: `Imported ${file.name}` }] }]
  await embedTransientDocumentAssets(content)
  const draftId = genDraftId()
  const now = toIsoTimestamp()
  const document: UnderleafDocument = {
    version: 2,
    schemaRevision: 2,
    id: draftId as UnderleafDocument["id"],
    title: source.title || file.name.replace(/\.[^.]+$/, ""),
    content: content as UnderleafDocument["content"],
    variables: [],
    publishing: {},
    createdAt: now,
    updatedAt: now,
  }

  try {
    const saved = options.desktop ? await saveLocalDocumentV2(document) : await saveDocumentV2(document)
    return saved.filePath ?? draftId
  } finally {
    releaseImportPreviews(source.items)
  }
}
