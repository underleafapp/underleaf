import path from "node:path"
import { z } from "zod"
import { canonicalJson } from "@underleaf/document-core/digest"
import { IMPORT_REVIEW_SCHEMA, type ImportReview } from "@underleaf/application-core/import"
import { DOCUMENT_ASSET_SCHEMA } from "@underleaf/application-core/render"
import { readBoundedFile, writeAtomicFile, fileDigest } from "../files/io"
import { RuntimeError, hasErrorCode } from "../errors"

const assetMetadataSchema = DOCUMENT_ASSET_SCHEMA.omit({ bytes: true })
const { pagination: _paginationField, assets: _assetsField, ...reviewFields } = IMPORT_REVIEW_SCHEMA.shape
const reviewMetadataSchema = z.object({
  ...reviewFields,
  assets: z.array(assetMetadataSchema).max(10_000),
}).strict().superRefine((review, context) => {
  if (review.target !== undefined && review.destination !== undefined) {
    context.addIssue({
      code: "custom",
      path: ["destination"],
      message: "An import review cannot replace a target and create a destination at the same time.",
    })
  }
})

/** Review metadata never embeds binary assets; every asset is content addressed. */
export class FileImportReviewStore {
  constructor(private readonly directory: string, private readonly now = Date.now) {}
  private file(reviewId: string) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(reviewId)) throw new RuntimeError("INVALID_INPUT", "Invalid import review handle.")
    return path.join(this.directory, "reviews", `${reviewId}.json`)
  }
  async put(review: ImportReview): Promise<void> {
    const validated = IMPORT_REVIEW_SCHEMA.parse(review)
    const assets = []
    for (const asset of validated.assets) {
      if (fileDigest(asset.bytes) !== asset.sha256) throw new RuntimeError("DOCUMENT_INVALID", "An import asset digest does not match its bytes.")
      await writeAtomicFile(path.join(this.directory, "review-assets", `${asset.sha256}.bin`), asset.bytes, { overwrite: true })
      const { bytes: _bytes, ...metadata } = asset
      assets.push(metadata)
    }
    const { pagination: _pagination, ...fullReview } = validated
    const metadata = reviewMetadataSchema.parse({ ...fullReview, assets })
    await writeAtomicFile(this.file(validated.reviewId), new TextEncoder().encode(canonicalJson(metadata)), { overwrite: true })
  }
  async get(reviewId: string): Promise<ImportReview | null> {
    let bytes: Uint8Array
    try {
      bytes = await readBoundedFile(this.file(reviewId))
    } catch (error) {
      if (hasErrorCode(error, "ENOENT")) return null
      throw error
    }
    let stored: unknown
    try {
      stored = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    } catch (error) {
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review is damaged. Create a new preview from the source file.", { cause: error })
    }
    const parsed = reviewMetadataSchema.safeParse(stored)
    if (!parsed.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review is damaged. Create a new preview from the source file.")
    if (Date.parse(parsed.data.expiresAt) <= this.now()) return null

    const assets = []
    for (const metadata of parsed.data.assets) {
      let assetBytes: Uint8Array
      try {
        assetBytes = await readBoundedFile(path.join(this.directory, "review-assets", `${metadata.sha256}.bin`))
      } catch (error) {
        throw new RuntimeError("STORAGE_UNAVAILABLE", "An import review asset is missing. Create a new preview from the source file.", { cause: error })
      }
      if (fileDigest(assetBytes) !== metadata.sha256) throw new RuntimeError("STORAGE_UNAVAILABLE", "An import review asset has changed. Create a new preview.")
      assets.push({ ...metadata, bytes: assetBytes })
    }
    const review = IMPORT_REVIEW_SCHEMA.safeParse({ ...parsed.data, assets })
    if (!review.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review is damaged. Create a new preview from the source file.")
    return review.data
  }
  async delete(reviewId: string): Promise<void> {
    // Persist expiry instead of removing the audit trail or shared assets.
    const review = await this.get(reviewId)
    if (review) await this.put({ ...review, expiresAt: new Date(0).toISOString() })
  }
}
