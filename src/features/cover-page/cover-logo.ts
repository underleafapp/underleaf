import { toast } from "sonner"
import { COVER_LOGO_MAX_LENGTH, safeCoverLogo } from "@underleaf/document-export/print/print-front"
import { compressImage } from "@/lib/image-compression"
import { convertHeicToJpeg } from "@/lib/upload-service"

/** Logo types the cover accepts, for the file picker. */
export const COVER_LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/heic,image/heif,.heic,.heif"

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

const TYPE_BY_EXTENSION: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml",
}

/** The file's image type; some pickers (the Mac app's) can leave `File.type` empty, so fall back to the extension. */
function imageType(file: File): string {
  if (file.type) return file.type
  return TYPE_BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? ""
}

/**
 * The picked file as the data URL stored in `coverPage.logo`. Raster images are
 * scaled down (PNG stays PNG, so transparency survives); SVG and GIF are kept as they are.
 */
export async function coverLogoFromFile(source: File, noun = "logo"): Promise<string> {
  const picked = await convertHeicToJpeg(source)
  const type = imageType(picked)
  const file = type === picked.type ? picked : new File([picked], picked.name, { type })
  const scaled = type === "image/png" || type === "image/jpeg" || type === "image/webp"
    ? await compressImage(file, { maxWidth: LOGO_MAX_PIXELS, quality: 0.9, format: type })
    : file
  const url = await readAsDataUrl(scaled)
  if (url.length > COVER_LOGO_MAX_LENGTH) throw new Error(`That image is too large for a ${noun}. Try one under 3 MB.`)
  const logo = safeCoverLogo(url)
  if (!logo || !(await decodes(logo))) throw new Error(`Use a PNG, JPEG, WebP, GIF or SVG image for the ${noun}.`)
  return logo
}

/** Asks for a logo file and reads it; undefined when cancelled or unusable (the person is told). */
export async function chooseCoverLogo(): Promise<string | undefined> {
  const file = await pickCoverLogoFile()
  if (!file) return undefined
  try {
    return await coverLogoFromFile(file)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "That image could not be used as a logo.")
    return undefined
  }
}

/** Whether the browser can draw the image: random bytes named `.png` would print as a broken picture. */
async function decodes(url: string): Promise<boolean> {
  const image = new Image()
  image.src = url
  try {
    await Promise.race([image.decode(), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5_000))])
    return image.naturalWidth > 0
  } catch {
    return false
  }
}

/**
 * Opens the file picker and resolves with the chosen file, or null when the person cancels.
 * The input stays in the page until the picker closes: WebKit can collect a
 * detached input while its panel is open, and the choice is then lost.
 */
export function pickCoverLogoFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = COVER_LOGO_ACCEPT
    input.hidden = true
    input.setAttribute("data-underleaf-ui", "")
    const finish = (file: File | null) => {
      input.remove()
      resolve(file)
    }
    input.addEventListener("change", () => finish(input.files?.[0] ?? null), { once: true })
    input.addEventListener("cancel", () => finish(null), { once: true })
    document.body.append(input)
    input.click()
  })
}
