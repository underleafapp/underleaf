import { useEffect, useState } from "react"
import type { PlotModel, PlotSamples } from "@underleaf/document-export/function-plot-svg"
import { documentWasmLoaded, loadDocumentWasm, samplePlotExpressions } from "./markdown-parse"

const EMPTY: PlotSamples = []
// The preview and both editing surfaces use the same samples. Caption and style
// edits do not change them; bound the cache so editing a long document stays cheap.
const cache = new Map<string, PlotSamples>()

export function plotSamples({ functions, xMin, xMax }: PlotModel): PlotSamples | undefined {
  const expressions = functions.map(({ expression }) => expression)
  if (expressions.every((expression) => !expression.trim())) return EMPTY
  const key = JSON.stringify([expressions, xMin, xMax])
  const cached = cache.get(key)
  if (cached) return cached

  const samples = samplePlotExpressions({ expressions, xMin, xMax })
  if (samples) {
    if (cache.size >= 64) cache.clear()
    cache.set(key, samples)
  }
  return samples
}

export function usePlotSamples(model: PlotModel) {
  const [loadState, setLoadState] = useState<"loaded" | "failed" | undefined>(() => documentWasmLoaded() ? "loaded" : undefined)
  const empty = model.functions.every(({ expression }) => !expression.trim())
  const samples = empty ? EMPTY : loadState === "loaded" ? plotSamples(model) : undefined
  const pending = !empty && loadState === undefined
  useEffect(() => {
    if (!pending) return
    let mounted = true
    void loadDocumentWasm().then(
      () => { if (mounted) setLoadState("loaded") },
      () => { if (mounted) setLoadState("failed") },
    )
    return () => { mounted = false }
  }, [pending])
  return { samples, pending }
}
