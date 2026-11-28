/**
 * Figure-region detection from a PDF operator list.
 *
 * pdfjs renders each page by replaying an operator list. Embedded images
 * (photos, figures) are drawn with the current CTM applied to the unit
 * rect `[0,0]x[width,height]` flipped vertically, so tracking the CTM
 * through `save`/`restore`/`transform` ops gives each image's placement in
 * page units — exactly the geometry the raster phase needs to crop it.
 *
 * Only `paintImageXObject` (named) and `paintInlineImageXObject` (inline)
 * are handled: image MASKS are alpha overlays, not content.
 *
 * The module is pure: op ids are supplied by the caller (which imports
 * pdfjs `OPS`) so tests can use arbitrary numbers.
 */

export interface PdfOp {
  fn: number
  args: unknown[]
}

export interface PdfOps {
  transform: number
  save: number
  restore: number
  /** `paintImageXObject` — args `[name, width, height]`. */
  paintNamedImage: number
  /** `paintInlineImageXObject` — args `[{ width, height }]`. */
  paintInlineImage: number
}

export interface ImageRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface FindImageRegionsOptions {
  pageWidth: number
  pageHeight: number
  /** Smallest region side (page units) to keep — filters icons/logos. */
  minSide?: number
  /** Largest fraction of the page a region may cover — filters backgrounds. */
  maxAreaRatio?: number
}

const DEFAULT_MIN_SIDE = 24
const DEFAULT_MAX_AREA_RATIO = 0.85

/** Multiply two 2D affine matrices (as pdfjs `Util.transform` does). */
function multiplyMatrices(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

/** Axis-aligned bbox of the quad produced by transforming the four corners. */
function quadBBox(transform: number[], px: number[], py: number[]): ImageRegion {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < px.length; i++) {
    const x = px[i] * transform[0] + py[i] * transform[2] + transform[4]
    const y = px[i] * transform[1] + py[i] * transform[3] + transform[5]
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Image pixel dimensions for a paint op, or null when the op is not a
 * supported image paint.
 */
function imageDimensions(fn: number, args: unknown[], ops: PdfOps): { width: number; height: number } | null {
  if (fn === ops.paintNamedImage) {
    const [, width, height] = args as [string, number, number]
    if (typeof width === "number" && typeof height === "number") {
      return { width, height }
    }
    return null
  }
  if (fn === ops.paintInlineImage) {
    const imgData = args[0] as { width?: number; height?: number } | undefined
    if (imgData && typeof imgData.width === "number" && typeof imgData.height === "number") {
      return { width: imgData.width, height: imgData.height }
    }
    return null
  }
  return null
}

/**
 * Find candidate figure regions. Returns regions in page units (viewport
 * space at scale 1), filtered to exclude icons and full-page backgrounds.
 * Near-duplicate placements (tiled/repeated images) are collapsed.
 */
export function findImageRegions(
  ops: PdfOp[],
  viewportTransform: number[],
  paintFns: PdfOps,
  options: FindImageRegionsOptions = { pageWidth: 0, pageHeight: 0 },
): ImageRegion[] {
  const minSide = options.minSide ?? DEFAULT_MIN_SIDE
  const maxAreaRatio = options.maxAreaRatio ?? DEFAULT_MAX_AREA_RATIO
  const pageArea = options.pageWidth * options.pageHeight

  const regions: ImageRegion[] = []
  const stack: number[][] = []
  let ctm = viewportTransform

  for (const op of ops) {
    if (op.fn === paintFns.save) {
      stack.push(ctm)
      continue
    }
    if (op.fn === paintFns.restore) {
      ctm = stack.pop() ?? ctm
      continue
    }
    if (op.fn === paintFns.transform) {
      ctm = multiplyMatrices(ctm, op.args as number[])
      continue
    }
    const dims = imageDimensions(op.fn, op.args, paintFns)
    if (!dims) continue

    // The image is drawn at (0,-height)-(width,0) in image units with the
    // current CTM (canvas.js: ctx.scale(1/w, -1/h) then draws that rect).
    const quad = quadBBox(
      ctm,
      [0, dims.width, 0, dims.width],
      [0, 0, -dims.height, -dims.height],
    )
    if (
      quad.width < minSide
      || quad.height < minSide
      || quad.width > options.pageWidth
      || quad.height > options.pageHeight
      || (pageArea > 0 && quad.width * quad.height > pageArea * maxAreaRatio)
    ) {
      continue
    }
    regions.push(quad)
  }

  // Drop near-duplicates (the same image drawn multiple times, e.g. tiled
  // or watermarked) by checking for substantial overlap (>80% of either region).
  const deduped: ImageRegion[] = []
  for (const region of regions) {
    const isDuplicate = deduped.some((r) => {
      const interX1 = Math.max(r.x, region.x)
      const interY1 = Math.max(r.y, region.y)
      const interX2 = Math.min(r.x + r.width, region.x + region.width)
      const interY2 = Math.min(r.y + r.height, region.y + region.height)
      const interW = Math.max(0, interX2 - interX1)
      const interH = Math.max(0, interY2 - interY1)
      const interArea = interW * interH
      const minArea = Math.min(r.width * r.height, region.width * region.height)
      return minArea > 0 && interArea / minArea > 0.8
    })
    if (!isDuplicate) deduped.push(region)
  }
  return deduped
}
