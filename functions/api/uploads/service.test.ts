import { describe, expect, it, vi } from "vitest"
import {
  CLIENT_KEY_RE,
  MAX_FILE_SIZE,
  buildUploadMetadata,
  createUploadTarget,
  findOwnedDraft,
  findUploadTarget,
  normalizeContentType,
  safeReadContentType,
  sanitizeFilename,
  validateDeclaredContentType,
  validateUploadSignature,
  validateUploadSize,
  validateUploadType,
} from "./service"

describe("upload domain policy", () => {
  it("keeps upload key and MIME policy explicit", () => {
    expect(CLIENT_KEY_RE.test("550e8400-e29b-41d4-a716-446655440000")).toBe(true)
    expect(validateUploadType("unknown")).toEqual({ status: 400, message: "Invalid upload type. Must be one of: draft-image, chat-image, chat-attachment" })
    expect(validateDeclaredContentType("chat-image", "image/svg+xml")).toEqual({ status: 415, message: "Only supported images and PDF attachments are accepted" })
    expect(validateDeclaredContentType("chat-image", "image/heic")?.message).toContain("convert to JPEG or PNG")
    expect(validateDeclaredContentType("chat-attachment", "application/pdf")).toBeNull()
    expect(normalizeContentType("image/png; charset=binary")).toBe("image/png")
  })

  it("enforces per-upload size limits and rejects mismatched signatures", () => {
    expect(validateUploadSize("draft-image", String(MAX_FILE_SIZE + 1), 1)?.status).toBe(413)
    expect(validateUploadSize("chat-image", null, 8 * 1024 * 1024 + 1)?.message).toContain("8MB")
    expect(validateUploadSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png")).toBeNull()
    expect(validateUploadSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/jpeg")?.status).toBe(415)
  })

  it("sanitizes metadata before an asset can become a capability URL", () => {
    expect(sanitizeFilename('  unsafe"\nname.png ')).toBe("unsafename.png")
    expect(sanitizeFilename(null)).toBe("image")
    expect(buildUploadMetadata("image/png", "photo.png")).toEqual({ contentType: "image/png", contentDisposition: 'inline; filename="photo.png"' })
    expect(safeReadContentType("image/svg+xml")).toBe("application/octet-stream")
  })
})

describe("upload ownership and dedupe", () => {
  it("builds stable owner-scoped R2 targets and reuses deduped rows", () => {
    const input = { ownerId: "u1", uploadType: "draft-image" as const, draftId: "d1", clientKey: "client-key" }
    const fresh = createUploadTarget(input, null)
    expect(fresh.storageKey).toMatch(/^drafts\/u1\/d1\/images\//)
    expect(createUploadTarget(input, { id: "existing", user_id: "u1", r2_key: "existing-key" })).toEqual({
      existing: { id: "existing", user_id: "u1", r2_key: "existing-key" },
      serverKey: "existing",
      storageKey: "existing-key",
    })
  })

  it("keeps ownership and dedupe SQL in the service", async () => {
    const first = vi.fn().mockResolvedValue({ id: "upload-1", user_id: "u1", r2_key: "r2" })
    const bind = vi.fn().mockReturnValue({ first })
    const db = { prepare: vi.fn().mockReturnValue({ bind }) } as unknown as D1Database
    const input = { ownerId: "u1", uploadType: "chat-image" as const, draftId: "", clientKey: "client-key" }
    await expect(findUploadTarget(db, input)).resolves.toMatchObject({ id: "upload-1" })
    await expect(findOwnedDraft(db, "d1", "u1")).resolves.toBe(true)
    expect(db.prepare).toHaveBeenNthCalledWith(1, expect.stringContaining("FROM uploads WHERE user_id = ?"))
    expect(db.prepare).toHaveBeenNthCalledWith(2, "SELECT id FROM drafts WHERE id = ? AND user_id = ?")
  })
})
