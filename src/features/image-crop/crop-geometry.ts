/**
 * Crop geometry for image blocks. A crop is stored on the `img` node as
 * fractions of the source image ({x, y, width, height} in 0..1), which the
 * browser print view and the CLI renderer both bake into the image bytes.
 * Everything here is pure so the cropper's feel can be tested without a DOM.
 */

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export type CropHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"

export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 }

/** The smallest crop, as a fraction of the image's shorter side. */
export const MIN_CROP = 0.04

const EPSILON = 0.001

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

/** A stored crop, clamped inside the image; undefined when absent, broken or the whole image. */
export function readCrop(value: unknown): CropRect | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  if (!finite(raw.x) || !finite(raw.y) || !finite(raw.width) || !finite(raw.height)) return undefined
  const x = clamp(raw.x, 0, 1)
  const y = clamp(raw.y, 0, 1)
  const width = clamp(raw.width, 0, 1 - x)
  const height = clamp(raw.height, 0, 1 - y)
  if (width <= 0 || height <= 0) return undefined
  const crop = { x, y, width, height }
  return isFullCrop(crop) ? undefined : crop
}

export function isFullCrop(crop: CropRect): boolean {
  return crop.x <= EPSILON && crop.y <= EPSILON && crop.width >= 1 - EPSILON && crop.height >= 1 - EPSILON
}

/** Rounded for storage, so files don't carry 17-digit noise from pointer math. */
export function roundCrop(crop: CropRect): CropRect {
  const round = (value: number) => Math.round(value * 10_000) / 10_000
  const x = round(crop.x)
  const y = round(crop.y)
  return { x, y, width: Math.min(round(crop.width), 1 - x), height: Math.min(round(crop.height), 1 - y) }
}

/** Width over height of the crop in pixels, for an image of `imageAspect` (natural width / height). */
export function cropPixelAspect(crop: CropRect, imageAspect: number): number {
  return (crop.width / crop.height) * imageAspect
}

/** The fraction-space width/height ratio that gives `pixelRatio` on this image. */
function fractionRatio(pixelRatio: number, imageAspect: number): number {
  return pixelRatio / imageAspect
}

function minSize(imageAspect: number): { width: number; height: number } {
  // MIN_CROP of the shorter side, in each axis's own fraction.
  return imageAspect >= 1
    ? { width: MIN_CROP / imageAspect, height: MIN_CROP }
    : { width: MIN_CROP, height: MIN_CROP * imageAspect }
}

export interface ResizeOptions {
  imageAspect: number
  /** Pixel width / height to hold, or undefined for a free crop. */
  ratio?: number
}

/**
 * Drag one handle of `start` by (dx, dy), both fractions of the image. The
 * opposite edge or corner stays put; a locked ratio grows from the dominant
 * axis and, on an edge handle, keeps the crop centred on the other axis.
 */
export function resizeCrop(start: CropRect, handle: CropHandle, dx: number, dy: number, options: ResizeOptions): CropRect {
  const min = minSize(options.imageAspect)
  const left = start.x
  const top = start.y
  const right = start.x + start.width
  const bottom = start.y + start.height
  const west = handle.includes("w")
  const east = handle.includes("e")
  const north = handle.includes("n")
  const south = handle.includes("s")

  if (options.ratio === undefined) {
    const nextLeft = west ? clamp(left + dx, 0, right - min.width) : left
    const nextRight = east ? clamp(right + dx, left + min.width, 1) : right
    const nextTop = north ? clamp(top + dy, 0, bottom - min.height) : top
    const nextBottom = south ? clamp(bottom + dy, top + min.height, 1) : bottom
    return { x: nextLeft, y: nextTop, width: nextRight - nextLeft, height: nextBottom - nextTop }
  }

  const k = fractionRatio(options.ratio, options.imageAspect)
  const minWidth = Math.max(min.width, min.height * k)

  if (west || east) {
    if (north || south) {
      // Corner: the opposite corner is the anchor.
      const anchorX = west ? right : left
      const anchorY = north ? bottom : top
      const proposedWidth = (west ? anchorX - (left + dx) : right + dx - anchorX)
      const proposedHeight = (north ? anchorY - (top + dy) : bottom + dy - anchorY)
      // Follow whichever axis the pointer moved further along, in screen terms.
      const width = Math.abs(proposedWidth - start.width) >= Math.abs(proposedHeight - start.height) * k
        ? proposedWidth
        : proposedHeight * k
      const roomX = west ? anchorX : 1 - anchorX
      const roomY = north ? anchorY : 1 - anchorY
      const fitted = clamp(width, minWidth, Math.min(roomX, roomY * k))
      const height = fitted / k
      return {
        x: west ? anchorX - fitted : anchorX,
        y: north ? anchorY - height : anchorY,
        width: fitted,
        height,
      }
    }
    // East or west edge: width follows the pointer, height grows about the vertical centre.
    const anchorX = west ? right : left
    const centerY = top + start.height / 2
    const proposed = west ? anchorX - (left + dx) : right + dx - anchorX
    const roomX = west ? anchorX : 1 - anchorX
    const roomY = 2 * Math.min(centerY, 1 - centerY)
    const width = clamp(proposed, minWidth, Math.min(roomX, roomY * k))
    const height = width / k
    return { x: west ? anchorX - width : anchorX, y: centerY - height / 2, width, height }
  }

  // North or south edge: height follows the pointer, width grows about the horizontal centre.
  const anchorY = north ? bottom : top
  const centerX = left + start.width / 2
  const proposed = north ? anchorY - (top + dy) : bottom + dy - anchorY
  const roomY = north ? anchorY : 1 - anchorY
  const roomX = 2 * Math.min(centerX, 1 - centerX)
  const height = clamp(proposed, minWidth / k, Math.min(roomY, roomX / k))
  const width = height * k
  return { x: centerX - width / 2, y: north ? anchorY - height : anchorY, width, height }
}

/** Slide the crop by (dx, dy) without changing its size, stopping at the image's edges. */
export function moveCrop(start: CropRect, dx: number, dy: number): CropRect {
  return {
    ...start,
    x: clamp(start.x + dx, 0, 1 - start.width),
    y: clamp(start.y + dy, 0, 1 - start.height),
  }
}

/**
 * A fresh crop dragged out from `origin` to `point` (fractions), as when the
 * pointer goes down on the dimmed area outside the current crop.
 */
export function drawCrop(origin: { x: number; y: number }, point: { x: number; y: number }, options: ResizeOptions): CropRect {
  const ox = clamp(origin.x, 0, 1)
  const oy = clamp(origin.y, 0, 1)
  const handle = `${point.y < oy ? "n" : "s"}${point.x < ox ? "w" : "e"}` as CropHandle
  const seed = { x: ox, y: oy, width: 0, height: 0 }
  return resizeCrop(seed, handle, point.x - ox, point.y - oy, options)
}

/**
 * The largest crop of `ratio` (pixel width / height) that fits in the image,
 * centred as close to `around`'s centre as the edges allow.
 */
export function fitRatio(around: CropRect, ratio: number, imageAspect: number): CropRect {
  const k = fractionRatio(ratio, imageAspect)
  const width = Math.min(1, k)
  const height = width / k
  const centerX = around.x + around.width / 2
  const centerY = around.y + around.height / 2
  return {
    x: clamp(centerX - width / 2, 0, 1 - width),
    y: clamp(centerY - height / 2, 0, 1 - height),
    width,
    height,
  }
}

/** A preset ratio turned to match the crop's current orientation (3:4 for a tall crop). */
export function orientRatio(ratio: number, crop: CropRect, imageAspect: number): number {
  const landscape = ratio >= 1
  const cropLandscape = cropPixelAspect(crop, imageAspect) >= 1
  return landscape === cropLandscape ? ratio : 1 / ratio
}

/**
 * How to show a cropped image in a box as wide as the figure: the box's
 * aspect ratio and the image's size and offset inside it, as percentages.
 */
export function cropDisplay(crop: CropRect, imageAspect: number): {
  aspectRatio: number
  width: string
  height: string
  left: string
  top: string
} {
  const percent = (value: number) => `${value * 100}%`
  return {
    aspectRatio: cropPixelAspect(crop, imageAspect),
    width: percent(1 / crop.width),
    height: percent(1 / crop.height),
    left: percent(-crop.x / crop.width),
    top: percent(-crop.y / crop.height),
  }
}
