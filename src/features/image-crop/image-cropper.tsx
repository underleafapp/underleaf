import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react"

import { Segmented } from "@/components/ui/segmented"
import { cn } from "@/lib/utils"

import {
  FULL_CROP,
  cropPixelAspect,
  drawCrop,
  fitRatio,
  isFullCrop,
  moveCrop,
  orientRatio,
  resizeCrop,
} from "./crop-geometry"
import type { CropHandle, CropRect } from "./crop-geometry"

type RatioKey = "free" | "original" | "1:1" | "4:3" | "3:2" | "16:9"

const RATIOS: ReadonlyArray<{ value: RatioKey; label: string; ratio?: number; title: string }> = [
  { value: "free", label: "Free", title: "Any shape" },
  { value: "original", label: "Original", title: "The image's own shape" },
  { value: "1:1", label: "1:1", ratio: 1, title: "Square" },
  { value: "4:3", label: "4:3", ratio: 4 / 3, title: "4:3. Click again to turn it" },
  { value: "3:2", label: "3:2", ratio: 3 / 2, title: "3:2. Click again to turn it" },
  { value: "16:9", label: "16:9", ratio: 16 / 9, title: "16:9. Click again to turn it" },
]

const HANDLES: ReadonlyArray<CropHandle> = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]

const HANDLE_CURSOR: Record<CropHandle, string> = {
  n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
  ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize",
}

type Drag =
  | { kind: "move"; start: CropRect; x: number; y: number; bounds: DOMRect }
  | { kind: "resize"; handle: CropHandle; start: CropRect; x: number; y: number; bounds: DOMRect }
  | { kind: "draw"; origin: { x: number; y: number }; bounds: DOMRect }

export interface ImageCropperProps {
  src: string
  alt: string
  naturalWidth: number
  naturalHeight: number
  initial: CropRect | undefined
  /** The finished crop, or undefined for the whole image. */
  onApply: (crop: CropRect | undefined) => void
  onCancel: () => void
}

/**
 * Crops an image in place on the page: the whole image shows with the kept
 * part lit, and the crop is dragged by its edges and corners, moved by
 * dragging inside it, or drawn anew by dragging on the dimmed part.
 */
export function ImageCropper({ src, alt, naturalWidth, naturalHeight, initial, onApply, onCancel }: ImageCropperProps) {
  const imageAspect = naturalWidth / naturalHeight
  const [crop, setCrop] = useState<CropRect>(initial ?? FULL_CROP)
  const [ratioKey, setRatioKey] = useState<RatioKey>("free")
  const [ratio, setRatio] = useState<number | undefined>(undefined)
  const [dragging, setDragging] = useState(false)
  // Presets and Reset glide; pointer drags follow the pointer exactly.
  const [gliding, setGliding] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const latest = useRef({ crop, onApply })
  latest.current = { crop, onApply }

  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true })
  }, [])

  // A click anywhere else on the page keeps the crop, as leaving a field keeps its text.
  useEffect(() => {
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return
      latest.current.onApply(finished(latest.current.crop))
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => document.removeEventListener("pointerdown", onPointerDown, true)
  }, [])

  const glideTo = (next: CropRect) => {
    setGliding(true)
    setCrop(next)
  }

  const chooseRatio = (key: RatioKey) => {
    const preset = RATIOS.find((option) => option.value === key)
    if (!preset) return
    if (key === "free") {
      setRatioKey(key)
      setRatio(undefined)
      return
    }
    let next: number
    if (key === "original") next = imageAspect
    else if (key === ratioKey && ratio !== undefined && preset.ratio !== 1) next = 1 / ratio
    else next = orientRatio(preset.ratio ?? 1, crop, imageAspect)
    setRatioKey(key)
    setRatio(next)
    glideTo(fitRatio(crop, next, imageAspect))
  }

  const reset = () => {
    setRatioKey("free")
    setRatio(undefined)
    glideTo(FULL_CROP)
  }

  const pointFor = (event: { clientX: number; clientY: number }, bounds: DOMRect) => ({
    x: (event.clientX - bounds.left) / bounds.width,
    y: (event.clientY - bounds.top) / bounds.height,
  })

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !stageRef.current) return
    event.preventDefault()
    event.stopPropagation()
    stageRef.current.focus({ preventScroll: true })
    try { stageRef.current.setPointerCapture(event.pointerId) } catch { /* not an active pointer */ }
    const bounds = stageRef.current.getBoundingClientRect()
    const target = event.target as HTMLElement
    const handle = target.closest<HTMLElement>("[data-crop-handle]")?.dataset.cropHandle as CropHandle | undefined
    if (handle) dragRef.current = { kind: "resize", handle, start: crop, x: event.clientX, y: event.clientY, bounds }
    else if (target.closest("[data-crop-box]")) dragRef.current = { kind: "move", start: crop, x: event.clientX, y: event.clientY, bounds }
    else dragRef.current = { kind: "draw", origin: pointFor(event, bounds), bounds }
    setGliding(false)
    setDragging(true)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === "draw") {
      const point = pointFor(event, drag.bounds)
      // Ignore a click without a drag, so it doesn't collapse the crop.
      if (Math.abs(point.x - drag.origin.x) * drag.bounds.width < 4 && Math.abs(point.y - drag.origin.y) * drag.bounds.height < 4) return
      setCrop(drawCrop(drag.origin, point, { imageAspect, ratio: lockFor(event) }))
      return
    }
    const dx = (event.clientX - drag.x) / drag.bounds.width
    const dy = (event.clientY - drag.y) / drag.bounds.height
    if (drag.kind === "move") setCrop(moveCrop(drag.start, dx, dy))
    // Shift holds the crop's shape while it is free.
    else setCrop(resizeCrop(drag.start, drag.handle, dx, dy, { imageAspect, ratio: lockFor(event, drag.start) }))
  }

  const lockFor = (event: { shiftKey: boolean }, start?: CropRect) =>
    ratio ?? (event.shiftKey ? (start ? cropPixelAspect(start, imageAspect) : imageAspect) : undefined)

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    // The crop ends where the pointer was let go, even if no move event arrived there.
    if (event.type === "pointerup") onPointerMove(event)
    dragRef.current = null
    setDragging(false)
    if (stageRef.current?.hasPointerCapture(event.pointerId)) stageRef.current.releasePointerCapture(event.pointerId)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys stay in the cropper: Enter must not split the block, Backspace must not delete it.
    if (event.key === "Tab") return
    event.stopPropagation()
    const step = event.shiftKey ? 0.1 : 0.01
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    }
    if (event.key === "Enter") {
      event.preventDefault()
      onApply(finished(crop))
    } else if (event.key === "Escape") {
      event.preventDefault()
      onCancel()
    } else if (moves[event.key]) {
      event.preventDefault()
      const [dx, dy] = moves[event.key]
      glideTo(moveCrop(crop, dx, dy))
    } else if (event.target === stageRef.current) {
      event.preventDefault()
    }
  }

  const box: CSSProperties = {
    left: `${crop.x * 100}%`,
    top: `${crop.y * 100}%`,
    width: `${crop.width * 100}%`,
    height: `${crop.height * 100}%`,
  }
  const pixels = `${Math.round(crop.width * naturalWidth)} × ${Math.round(crop.height * naturalHeight)}`

  return (
    <div ref={rootRef} data-underleaf-ui className="relative" onKeyDown={onKeyDown}>
      <div
        ref={stageRef}
        role="application"
        aria-label="Crop image. Drag the edges or corners, drag inside to move, arrow keys to nudge, Enter to finish, Escape to cancel."
        tabIndex={0}
        className="relative cursor-crosshair touch-none select-none overflow-hidden rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest("[data-crop-box]")) onApply(finished(crop))
        }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="pointer-events-none block w-full"
          style={{ maxHeight: "none", maxWidth: "100%", aspectRatio: imageAspect, objectFit: "fill" }}
        />
        <div
          data-crop-box
          className={cn(
            "absolute cursor-move animate-in fade-in-0 duration-200",
            gliding && !dragging && "transition-[left,top,width,height] duration-200 ease-out",
          )}
          style={{ ...box, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)", outline: "1px solid rgb(255 255 255 / 0.9)" }}
          onTransitionEnd={() => setGliding(false)}
        >
          <ThirdsGrid visible={dragging} />
          {HANDLES.map((handle) => <Handle key={handle} handle={handle} />)}
          <span
            className={cn(
              "pointer-events-none absolute top-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-2xs font-medium text-white tabular-nums transition-opacity duration-150",
              dragging ? "opacity-100" : "opacity-0",
            )}
          >
            {pixels}
          </span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5" onPointerDown={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-1.5 rounded-full p-1 surface-floating">
          <Segmented label="Shape" value={ratioKey} options={RATIOS} onChange={chooseRatio} className="w-[340px]" />
          <button
            type="button"
            title="Show the whole image"
            aria-label="Reset crop"
            disabled={isFullCrop(crop)}
            onClick={reset}
            className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <ArrowCounterClockwiseIcon className="size-4" />
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-full px-3 text-xs font-medium text-muted-foreground hover:bg-fill-hover hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply(finished(crop))}
            className="h-7 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function finished(crop: CropRect): CropRect | undefined {
  return isFullCrop(crop) ? undefined : crop
}

function ThirdsGrid({ visible }: { visible: boolean }) {
  return (
    <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-150", visible ? "opacity-100" : "opacity-0")}>
      <span className="absolute inset-y-0 left-1/3 w-px bg-white/45" />
      <span className="absolute inset-y-0 left-2/3 w-px bg-white/45" />
      <span className="absolute inset-x-0 top-1/3 h-px bg-white/45" />
      <span className="absolute inset-x-0 top-2/3 h-px bg-white/45" />
    </div>
  )
}

/** A generous invisible hit area with a small white mark: an L at corners, a bar on edges. */
function Handle({ handle }: { handle: CropHandle }) {
  const corner = handle.length === 2
  const position: CSSProperties = {
    top: handle.includes("n") ? 0 : handle.includes("s") ? "100%" : "50%",
    left: handle.includes("w") ? 0 : handle.includes("e") ? "100%" : "50%",
    cursor: HANDLE_CURSOR[handle],
  }
  return (
    <div
      data-crop-handle={handle}
      className="absolute z-10 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
      style={position}
    >
      {corner ? (
        <span
          className="pointer-events-none absolute size-4 border-white drop-shadow-[0_0_1px_rgb(0_0_0/0.6)]"
          style={{
            borderTopWidth: handle.includes("n") ? 3 : 0,
            borderBottomWidth: handle.includes("s") ? 3 : 0,
            borderLeftWidth: handle.includes("w") ? 3 : 0,
            borderRightWidth: handle.includes("e") ? 3 : 0,
            top: handle.includes("n") ? 12 : undefined,
            bottom: handle.includes("s") ? 12 : undefined,
            left: handle.includes("w") ? 12 : undefined,
            right: handle.includes("e") ? 12 : undefined,
          }}
        />
      ) : (
        <span
          className={cn(
            "pointer-events-none rounded-full bg-white drop-shadow-[0_0_1px_rgb(0_0_0/0.6)]",
            handle === "n" || handle === "s" ? "h-[3px] w-5" : "h-5 w-[3px]",
          )}
          style={{ marginTop: handle === "n" ? 2 : handle === "s" ? -2 : 0, marginLeft: handle === "w" ? 2 : handle === "e" ? -2 : 0 }}
        />
      )}
    </div>
  )
}
