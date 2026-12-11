import { describe, expect, it } from "vitest"

import {
  FULL_CROP,
  cropDisplay,
  cropPixelAspect,
  drawCrop,
  fitRatio,
  moveCrop,
  orientRatio,
  readCrop,
  resizeCrop,
  roundCrop,
} from "./crop-geometry"
import type { CropRect } from "./crop-geometry"

const inside = (crop: CropRect) => {
  expect(crop.x).toBeGreaterThanOrEqual(0)
  expect(crop.y).toBeGreaterThanOrEqual(0)
  expect(crop.x + crop.width).toBeLessThanOrEqual(1 + 1e-9)
  expect(crop.y + crop.height).toBeLessThanOrEqual(1 + 1e-9)
}

describe("readCrop", () => {
  it("treats a missing, broken or whole-image crop as none", () => {
    expect(readCrop(undefined)).toBeUndefined()
    expect(readCrop({ x: 0, y: 0, width: 1, height: 1 })).toBeUndefined()
    expect(readCrop({ x: "0", y: 0, width: 1, height: 1 })).toBeUndefined()
    expect(readCrop({ x: 0, y: 0, width: 0, height: 0.5 })).toBeUndefined()
    expect(readCrop([0, 0, 1, 1])).toBeUndefined()
  })

  it("clamps a crop that runs off the image", () => {
    expect(readCrop({ x: 0.5, y: -1, width: 0.9, height: 0.5 })).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 })
  })
})

describe("resizeCrop", () => {
  it("moves only the dragged edges of a free crop", () => {
    const start = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 }
    expect(resizeCrop(start, "se", 0.1, -0.1, { imageAspect: 1 })).toEqual({ x: 0.2, y: 0.2, width: 0.7, height: 0.5 })
    const west = resizeCrop(start, "w", -0.5, 0, { imageAspect: 1 })
    expect(west.x).toBe(0)
    expect(west.width).toBeCloseTo(0.8)
  })

  it("never inverts or collapses the crop", () => {
    const crop = resizeCrop({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, "e", -2, 0, { imageAspect: 1 })
    expect(crop.width).toBeGreaterThan(0)
    expect(crop.x).toBe(0.2)
  })

  it("holds a locked ratio from a corner, inside the image", () => {
    const crop = resizeCrop({ x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, "se", 0.9, 0.1, { imageAspect: 2, ratio: 16 / 9 })
    inside(crop)
    expect(cropPixelAspect(crop, 2)).toBeCloseTo(16 / 9)
    expect(crop.x).toBe(0.1)
    expect(crop.y).toBe(0.1)
  })

  it("keeps an edge drag centred on the other axis when the ratio is locked", () => {
    const start = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
    const crop = resizeCrop(start, "e", 0.1, 0, { imageAspect: 1, ratio: 1 })
    expect(cropPixelAspect(crop, 1)).toBeCloseTo(1)
    expect(crop.y + crop.height / 2).toBeCloseTo(0.5)
    inside(crop)
  })
})

describe("moveCrop and drawCrop", () => {
  it("stops a moved crop at the image's edges", () => {
    expect(moveCrop({ x: 0.5, y: 0.5, width: 0.4, height: 0.4 }, 0.5, -1)).toEqual({ x: 0.6, y: 0, width: 0.4, height: 0.4 })
  })

  it("draws a new crop in any direction from where the drag began", () => {
    const crop = drawCrop({ x: 0.6, y: 0.6 }, { x: 0.2, y: 0.3 }, { imageAspect: 1 })
    expect(crop.x).toBeCloseTo(0.2)
    expect(crop.y).toBeCloseTo(0.3)
    expect(crop.width).toBeCloseTo(0.4)
    expect(crop.height).toBeCloseTo(0.3)
  })
})

describe("ratios", () => {
  it("fits the largest crop of a ratio around the current one", () => {
    const square = fitRatio({ x: 0.7, y: 0, width: 0.3, height: 1 }, 1, 2)
    expect(cropPixelAspect(square, 2)).toBeCloseTo(1)
    expect(square.height).toBe(1)
    expect(square.x + square.width).toBeCloseTo(1)
    inside(square)
  })

  it("turns a preset to match a tall crop", () => {
    expect(orientRatio(4 / 3, { x: 0, y: 0, width: 0.3, height: 1 }, 1)).toBeCloseTo(3 / 4)
    expect(orientRatio(4 / 3, FULL_CROP, 1.5)).toBeCloseTo(4 / 3)
  })
})

describe("cropDisplay", () => {
  it("places the whole image so only the crop shows", () => {
    expect(cropDisplay({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 2)).toEqual({
      aspectRatio: 4,
      width: "200%",
      height: "400%",
      left: "-50%",
      top: "-200%",
    })
  })

  it("rounds stored crops and keeps them inside the image", () => {
    expect(roundCrop({ x: 0.123456789, y: 0.5, width: 0.876549, height: 0.5 })).toEqual({ x: 0.1235, y: 0.5, width: 0.8765, height: 0.5 })
  })
})
