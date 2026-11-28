import { describe, expect, it } from 'vitest'
import { clampZoom, MAX_ZOOM, MIN_ZOOM, stepZoom } from './zoom-store'

describe('page zoom steps', () => {
  it('steps from a fitted scale to the next round step', () => {
    expect(stepZoom(0.899, 1)).toBe(1)
    expect(stepZoom(0.93, -1)).toBe(0.9)
    expect(stepZoom(1, 1)).toBe(1.1)
  })

  it('never zooms in when asked to zoom out from a fitted scale below the smallest step', () => {
    expect(stepZoom(0.35, -1)).toBe(0.35)
  })

  it('stops at the ends', () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
    expect(clampZoom(10)).toBe(MAX_ZOOM)
    expect(clampZoom(0.1)).toBe(MIN_ZOOM)
  })
})
