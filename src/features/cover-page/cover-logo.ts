import { COVER_LOGO_MAX_LENGTH, safeCoverLogo } from "@underleaf/document-export/print/print-front"
import { compressImage, HEIC_UNSUPPORTED_MESSAGE, isHeicFile } from "@/lib/image-compression"

/** Logo types the cover accepts, for the file picker. */
export const COVER_LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml"

/** A logo prints at most 60 mm wide; 1200 px keeps it sharp at 500 dpi. */
const LOGO_MAX_PIXELS = 1200

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the image."))
    reader.readAsDataURL(file)
  })
}

/**
 * The picked file as the data URL stored in `coverPage.logo`. Raster images are
 * scaled down (PNG stays PNG, so transparency survives); SVG and GIF are kept as they are.
 */
export async function coverLogoFromFile(file: File): Promise<string> {
  if (isHeicFile(file)) throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  const scaled = file.type === "image/png" || file.type === "image/jpeg" || file.type === "image/webp"
    ? await compressImage(file, { maxWidth: LOGO_MAX_PIXELS, quality: 0.9, format: file.type })
    : file
  const url = await readAsDataUrl(scaled)
  if (url.length > COVER_LOGO_MAX_LENGTH) throw new Error("That image is too large for a logo. Try one under 3 MB.")
  const logo = safeCoverLogo(url)
  if (!logo) throw new Error("Use a PNG, JPEG, WebP, GIF or SVG image for the logo.")
  return logo
}

/** Opens the file picker and resolves with the chosen file, or null when the person cancels. */
export function pickCoverLogoFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = COVER_LOGO_ACCEPT
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.addEventListener("cancel", () => resolve(null))
    input.click()
  })
}
