/** Compute a printed image's pixel width from its display width and page content area. */
export function getTargetWidth(
  displayWidthPct: number,
  naturalWidth: number,
  contentAreaWidthMM: number,
  dpi = 200,
): number {
  const targetPx = Math.round(contentAreaWidthMM * (displayWidthPct / 100) * (dpi / 25.4))
  return Math.max(100, Math.min(naturalWidth, targetPx))
}

/** Preserve the editor's size-aware image quality curve for headless exports. */
export function qualityFromLevel(level: number, fileSize: number): number {
  const baseQuality = 0.1 + (level / 100) * 0.85
  const mb = fileSize / (1024 * 1024)
  const sizeFactor = Math.max(0.4, 1 - Math.log2(Math.max(1, mb)) * 0.12)
  return Math.round(Math.max(0.1, Math.min(0.95, baseQuality * sizeFactor)) * 100) / 100
}
