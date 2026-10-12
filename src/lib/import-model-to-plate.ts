import type { Value } from "platejs"
import { assetService } from "@/lib/asset-service"
export { importItemsToDocumentIr, importModelToPlateValue, tryConvertImportMath } from "@underleaf/document-export/import-model-mapper"
export type { ImportModelToPlateOptions } from "@underleaf/document-export/import-model-mapper"

/** Upload transient import files before the Plate value crosses persistence. */
export async function materializeImportedPlateImages(value: Value, draftId: string): Promise<Value> {
  const images: Record<string, unknown>[] = []
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return
    const record = node as Record<string, unknown>
    if (record.type === "img" && typeof File !== "undefined" && record.file instanceof File) images.push(record)
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  value.forEach(visit)
  await Promise.all(images.map(async (node, index) => {
    const file = node.file
    if (!(typeof File !== "undefined" && file instanceof File)) return
    const result = await assetService.upload(String(node.id || `import-image-${index + 1}`), file, {
      type: "draft-image",
      draftId,
      compress: true,
    })
    node.url = result.url
    delete node.file
    delete node.preview
  }))
  return value
}
