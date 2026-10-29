function normalizeContentType(raw: string | undefined): string {
  return (raw ?? "").split(";", 1)[0].trim().toLowerCase()
}

function hasPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((value, index) => bytes[index] === value)
}

/** Detect unambiguous media signatures; R2 metadata is not trusted. */
export function sniffAttachmentContentType(bytes: Uint8Array): string | null {
  if (hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
  if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg"
  if (hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return "image/gif"
  if (hasPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp"
  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"
  if (hasPrefix(bytes, [0x42, 0x4d])) return "image/bmp"
  if (hasPrefix(bytes, [0x49, 0x49, 0x2a, 0x00]) || hasPrefix(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "image/tiff"
  // AVIF is an ISO BMFF file with an avif/avis major brand at bytes 8-11.
  if ((bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70)
      && ((bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66)
        || (bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x73))) return "image/avif"
  return null
}

export function validateAttachmentSignature(bytes: Uint8Array, declaredContentType: string): boolean {
  const declared = normalizeContentType(declaredContentType)
  const actual = sniffAttachmentContentType(bytes)
  return actual !== null && actual === declared
}
