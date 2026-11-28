import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearPreviewPerformance,
  createPreviewPerformance,
  finishPreviewPerformance,
  markPreviewArtifactReady,
  markPreviewPdfReady,
  PREVIEW_PERFORMANCE_METRICS,
  startPreviewPerformance,
} from "./performance"

describe("live preview performance instrumentation", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("measures artifact, compile, first paint, and total preview stages", () => {
    const mark = vi.spyOn(performance, "mark")
    const measure = vi.spyOn(performance, "measure")
    const trace = createPreviewPerformance(17)

    startPreviewPerformance(trace)
    markPreviewArtifactReady(trace)
    markPreviewPdfReady(trace)
    finishPreviewPerformance(trace)

    expect(mark).toHaveBeenCalledWith("underleaf.preview.17.scheduled", undefined)
    expect(mark).toHaveBeenCalledWith("underleaf.preview.17.start", undefined)
    expect(measure).toHaveBeenCalledWith(PREVIEW_PERFORMANCE_METRICS.debounce, trace.scheduledMark, trace.startMark)
    expect(measure).toHaveBeenCalledWith(PREVIEW_PERFORMANCE_METRICS.artifact, trace.startMark, trace.artifactMark)
    expect(measure).toHaveBeenCalledWith(PREVIEW_PERFORMANCE_METRICS.compile, trace.artifactMark, trace.pdfMark)
    expect(measure).toHaveBeenCalledWith(PREVIEW_PERFORMANCE_METRICS.pdfLoad, trace.pdfMark, trace.paintMark)
    expect(measure).toHaveBeenCalledWith(PREVIEW_PERFORMANCE_METRICS.total, trace.scheduledMark, trace.paintMark)
  })

  it("does not close a cancelled or already completed preview span", () => {
    const measure = vi.spyOn(performance, "measure")
    const cancelled = createPreviewPerformance(1)
    clearPreviewPerformance(cancelled)
    startPreviewPerformance(cancelled)
    markPreviewArtifactReady(cancelled)
    markPreviewPdfReady(cancelled)
    finishPreviewPerformance(cancelled)

    const completed = createPreviewPerformance(2)
    startPreviewPerformance(completed)
    markPreviewArtifactReady(completed)
    markPreviewPdfReady(completed)
    finishPreviewPerformance(completed)
    finishPreviewPerformance(completed)

    expect(measure).toHaveBeenCalledTimes(5)
    expect(measure).toHaveBeenNthCalledWith(1, PREVIEW_PERFORMANCE_METRICS.debounce, completed.scheduledMark, completed.startMark)
    expect(measure).toHaveBeenNthCalledWith(2, PREVIEW_PERFORMANCE_METRICS.artifact, completed.startMark, completed.artifactMark)
    expect(measure).toHaveBeenNthCalledWith(3, PREVIEW_PERFORMANCE_METRICS.compile, completed.artifactMark, completed.pdfMark)
    expect(measure).toHaveBeenNthCalledWith(4, PREVIEW_PERFORMANCE_METRICS.pdfLoad, completed.pdfMark, completed.paintMark)
    expect(measure).toHaveBeenNthCalledWith(5, PREVIEW_PERFORMANCE_METRICS.total, completed.scheduledMark, completed.paintMark)
  })
})
