export const MIN_PDF_SCALE = 0.25
export const MAX_PDF_SCALE = 5
export const PDF_WHEEL_ZOOM_FACTOR = 1.03

export function clampPdfScale(scale: number): number {
  return Math.max(MIN_PDF_SCALE, Math.min(MAX_PDF_SCALE, scale))
}

export function roundPdfScale(scale: number): number {
  return Math.round(clampPdfScale(scale) * 100) / 100
}

export function scaleFromWheel(currentScale: number, deltaY: number): number {
  const factor = deltaY > 0 ? 1 / PDF_WHEEL_ZOOM_FACTOR : PDF_WHEEL_ZOOM_FACTOR
  return roundPdfScale(currentScale * factor)
}

export function scaleFromPinch(initialScale: number, initialDistance: number, distance: number): number {
  if (!Number.isFinite(initialDistance) || initialDistance <= 0 || !Number.isFinite(distance)) {
    return roundPdfScale(initialScale)
  }
  return roundPdfScale(initialScale * (Math.max(distance, 1) / initialDistance))
}
