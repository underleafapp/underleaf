/**
 * Layout primitives for the PDF preview window.
 *
 * Keeping this calculation independent from react-pdf makes the page-window
 * policy deterministic and easy to exercise without a browser or a canvas.
 */

export const PDF_SMALL_DOCUMENT_PAGE_COUNT = 3
export const PDF_PAGE_WINDOW_BUFFER = 1
export const PDF_PAGE_GAP = 16
export const PDF_PAGE_PADDING = 16
export const PDF_PAGE_ASPECT_RATIO = 1.4142

export interface PdfWindowLayout {
  start: number
  end: number
  topOffset: number
  bottomOffset: number
}

export interface PdfScrollAnchor {
  pageIndex: number
  /** Position from the page top, expressed as a fraction of its height. */
  pageOffset: number
}

function pageHeightAt(index: number, pageWidth: number, pageHeights: readonly number[]) {
  const measured = pageHeights[index]
  return measured && measured > 0 ? measured : pageWidth * PDF_PAGE_ASPECT_RATIO
}

/** Capture the page and within-page position at the top of the scroll viewport. */
export function capturePdfScrollAnchor(
  scrollTop: number,
  numPages: number,
  pageWidth: number,
  pageHeights: readonly number[],
): PdfScrollAnchor | null {
  if (numPages <= 0 || pageWidth <= 0) return null

  let pageTop = PDF_PAGE_PADDING
  for (let pageIndex = 0; pageIndex < numPages; pageIndex += 1) {
    const pageHeight = pageHeightAt(pageIndex, pageWidth, pageHeights)
    if (scrollTop <= pageTop + pageHeight || pageIndex === numPages - 1) {
      const pageOffset = Math.max(0, Math.min(1, (scrollTop - pageTop) / pageHeight))
      return { pageIndex, pageOffset }
    }
    pageTop += pageHeight + PDF_PAGE_GAP
  }

  return null
}

/** Resolve a saved page anchor into the replacement PDF's scroll coordinates. */
export function restorePdfScrollAnchor(
  anchor: PdfScrollAnchor,
  numPages: number,
  pageWidth: number,
  pageHeights: readonly number[],
): number {
  if (numPages <= 0 || pageWidth <= 0) return 0

  const pageIndex = Math.max(0, Math.min(numPages - 1, Math.floor(anchor.pageIndex)))
  let pageTop = PDF_PAGE_PADDING
  for (let index = 0; index < pageIndex; index += 1) {
    pageTop += pageHeightAt(index, pageWidth, pageHeights) + PDF_PAGE_GAP
  }

  const pageHeight = pageHeightAt(pageIndex, pageWidth, pageHeights)
  const pageOffset = Math.max(0, Math.min(1, anchor.pageOffset))
  return pageTop + pageHeight * pageOffset
}

export function computePdfWindowLayout(
  scrollTop: number,
  viewportHeight: number,
  numPages: number,
  pageWidth: number,
  pageHeights: readonly number[],
): PdfWindowLayout {
  if (numPages <= 0) {
    return { start: 0, end: -1, topOffset: 0, bottomOffset: 0 }
  }

  // top[i] is the top edge of page i within the content column (excluding
  // the container's top padding). The total includes the gap after every
  // page except the last.
  const top: number[] = new Array(numPages)
  const heights: number[] = new Array(numPages)
  let cursor = 0
  for (let index = 0; index < numPages; index += 1) {
    heights[index] = pageHeightAt(index, pageWidth, pageHeights)
    top[index] = cursor
    cursor += heights[index] + (index < numPages - 1 ? PDF_PAGE_GAP : 0)
  }
  const total = cursor

  let start = 0
  for (let index = 0; index < numPages; index += 1) {
    if (top[index] + heights[index] > scrollTop - PDF_PAGE_PADDING - PDF_PAGE_GAP) {
      start = index
      break
    }
    start = index + 1
  }

  const viewportBottom = scrollTop + viewportHeight
  let end = start
  for (let index = start; index < numPages; index += 1) {
    if (top[index] > viewportBottom + PDF_PAGE_GAP) break
    end = index
  }

  start = Math.max(0, start - PDF_PAGE_WINDOW_BUFFER)
  end = Math.min(numPages - 1, end + PDF_PAGE_WINDOW_BUFFER)
  if (end < start) end = start
  if (scrollTop <= PDF_PAGE_PADDING) start = 0

  const topOffset = start === 0 ? 0 : top[start]
  const windowEnd = top[end] + heights[end]
  const bottomOffset = Math.max(0, total - windowEnd)
  return { start, end, topOffset, bottomOffset }
}
