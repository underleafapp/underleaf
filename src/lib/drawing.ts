import { toPng as drawesomeToPng, type Board } from "drawesome"
import {
  DRAWING_BOARD,
  DrawingRenderError,
  sanitizeStrokes,
} from "@underleaf/document-export/drawing"

export * from "@underleaf/document-export/drawing"

export function drawingSvgToFile(svg: string, name = "drawing.svg"): File {
  return new File([svg], name, { type: "image/svg+xml" })
}

/** Rasterize the drawing for browser-only DOCX conversion. */
export async function rasterizeDrawingToPng(
  strokes: unknown,
  board: Board = DRAWING_BOARD,
  scale = 2,
): Promise<File> {
  try {
    const blob = await drawesomeToPng(sanitizeStrokes(strokes), board.w, board.h, null, scale)
    if (!blob || blob.size === 0) throw new DrawingRenderError("Drawing PNG export produced no data")
    return new File([blob], "drawing.png", { type: "image/png" })
  } catch (error) {
    if (error instanceof DrawingRenderError) throw error
    throw new DrawingRenderError(error instanceof Error ? error.message : String(error))
  }
}
