#!/usr/bin/env node
// Applies a small hotfix to the pinned drawesome build (0.1.1). The upstream
// package has not shipped a fix, and patch-package refuses to run under bun
// (it requires npm/yarn lockfiles), so this script is wired into "postinstall"
// instead — a fresh `bun install` (which `bun run build` performs) always
// re-applies it.
//
// The problems, all visible on phones:
//   1. DrawSurface recomputed the whole live-stroke geometry on every
//      pointermove (O(points) per event, O(points^2) per stroke). On a phone
//      the main thread saturated mid-stroke, the browser paced or dropped the
//      remaining pointer events and the stroke never completed. Fix: coalesce
//      preview updates to one requestAnimationFrame — recording stays
//      per-event, only the geometry and render are per-frame.
//   2. The stroke ended on pointerleave, so crossing the canvas edge or the
//      toolbar overlay committed a stub. Fix: while a stroke is active,
//      pointermove/up/cancel are tracked at window level (capture phase,
//      stopImmediatePropagation), so the stroke follows the finger anywhere
//      and only ends on pointerup/cancel.
//   3. getStroke's streamline smoothing is an exponential moving average; its
//      terminal value lagged the last input point, so with sparse input
//      (fast flicks, coalesced events) the stroke's tail was truncated — the
//      final finger position was recorded but never drawn. Fix: pin the last
//      smoothed point to the raw last input point.
//   4. The brush cursor is a thin translucent ring (62% black, 1px, 3.5-board
//      unit minimum radius) that is nearly invisible on the white canvas.
//      Fix: darker ring (90%), 1.5px, 5-board-unit minimum radius. The white
//      halo is kept — it separates the ring from ink strokes.
//
// Each edit carries a marker that only exists in its patched form: if the
// marker is present the edit is already applied (idempotent re-runs and
// incremental updates both work); otherwise the pristine anchor must be found
// exactly once before writing. Any deviation (the dependency was upgraded or
// its build changed) fails the install loudly instead of silently shipping a
// stale or half-patched file.
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const DIST = join(ROOT, "node_modules", "drawesome", "dist")
export const DRAWESOME_VERSION = "0.1.1"
export const DRAWESOME_INTEGRITY = "sha512-HPFnbyyqZ9IrkS+ETAwcA6wZ4gZDgfrD4fSMcsRFvkDtuZ6a+svR6tPYM340ouAGAgcva2QuslqIX6FR6L4FcA=="
export const PATCHED_SHA256 = {
  "index.js": "bea9f0350d522c631f27ec3bbf40c96d3bf1dd6c8eca40d947c12eb6ae975a63",
  "index.cjs": "7ca4db2b95b75638c9070d4230af04c2ae25f1e2022ed44b44fdd3cb5df344ff",
}

export const EDITS = {
  "index.js": [["  useRef as useRef2,\n  useState as useState2\n} from \"react\";", "  useRef as useRef2,\n  useState as useState2,\n  useEffect as useEffect6\n} from \"react\";", "useEffect as useEffect6"], ["  const realPressure = useRef2(false);", "  const realPressure = useRef2(false);\n  // Long strokes on phones: recording stays per-pointermove, but the live\n  // preview (full freehand geometry + re-render) is coalesced to one update\n  // per animation frame. Without this the per-event cost grows linearly and\n  // a long stroke saturates the main thread, so the browser paces or drops\n  // the remaining pointer events and the stroke never completes.\n  const previewRaf = useRef2(null);\n  const queuePreview = () => {\n    if (previewRaf.current !== null) return;\n    previewRaf.current = requestAnimationFrame(() => {\n      previewRaf.current = null;\n      setCurrent(pointsRef.current);\n    });\n  };\n  // While a stroke is active, pointer tracking moves to window-level capture\n  // listeners, so the stroke follows the finger even past the canvas edges,\n  // under the toolbar, or when element-level capture is dropped (an iOS\n  // quirk). stopImmediatePropagation keeps the surface's own handlers from\n  // double-processing the same event.\n  const windowLock = useRef2(null);\n  const lockWindow = () => {\n    if (windowLock.current) return;\n    const onMove = (e) => {\n      if (disabled || e.pointerId !== activePointer.current) return;\n      if (e.pointerType === \"touch\" && sawPen.current) return;\n      const { x, y } = toBoard(e.clientX, e.clientY);\n      if (e.pointerType !== \"touch\") setHover({ x, y });\n      if (!drawingNow.current) return;\n      if (e.pointerType === \"pen\" && e.pressure > 0 && e.pressure !== 0.5) {\n        realPressure.current = true;\n      }\n      const pts = pointsRef.current;\n      const pressure = e.pressure || 0.5;\n      if (e.shiftKey) {\n        if (!straight.current) {\n          straight.current = {\n            anchor: pts[pts.length - 1] ?? [x, y, pressure],\n            heading: null,\n            settled: pts\n          };\n        }\n        const st = straight.current;\n        const dx = x - st.anchor[0];\n        const dy = y - st.anchor[1];\n        if (st.heading === null) {\n          if (Math.hypot(dx, dy) < 16) return;\n          st.heading = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;\n        }\n        const cos = Math.cos(st.heading);\n        const sin = Math.sin(st.heading);\n        const along = dx * cos + dy * sin;\n        const tip = [\n          st.anchor[0] + cos * along,\n          st.anchor[1] + sin * along,\n          pressure\n        ];\n        pointsRef.current = [\n          ...st.settled,\n          ...runPoints(st.anchor, tip, pressure)\n        ];\n        queuePreview();\n        e.stopImmediatePropagation();\n        return;\n      }\n      straight.current = null;\n      const last = pts[pts.length - 1];\n      if (last && Math.hypot(x - last[0], y - last[1]) < 1.1) return;\n      pointsRef.current = [...pts, [x, y, pressure]];\n      queuePreview();\n      e.stopImmediatePropagation();\n    };\n    const onEnd = (e) => {\n      if (e.pointerId !== activePointer.current) return;\n      e.stopImmediatePropagation();\n      endGesture();\n    };\n    window.addEventListener(\"pointermove\", onMove, true);\n    window.addEventListener(\"pointerup\", onEnd, true);\n    window.addEventListener(\"pointercancel\", onEnd, true);\n    windowLock.current = () => {\n      window.removeEventListener(\"pointermove\", onMove, true);\n      window.removeEventListener(\"pointerup\", onEnd, true);\n      window.removeEventListener(\"pointercancel\", onEnd, true);\n    };\n  };\n  const unlockWindow = () => {\n    if (windowLock.current) {\n      windowLock.current();\n      windowLock.current = null;\n    }\n  };\n  useEffect6(() => {\n    return () => {\n      if (previewRaf.current !== null) {\n        cancelAnimationFrame(previewRaf.current);\n        previewRaf.current = null;\n      }\n      unlockWindow();\n    };\n  }, []);", "// Long strokes on phones: recording stays per-pointermove"], ["    pointsRef.current = [p];\n    setCurrent([p]);\n  };", "    pointsRef.current = [p];\n    setCurrent([p]);\n    lockWindow();\n  };", "setCurrent([p]);\n    lockWindow();"], ["      pointsRef.current = [\n        ...st.settled,\n        ...runPoints(st.anchor, tip, pressure)\n      ];\n      setCurrent(pointsRef.current);\n      return;", "      pointsRef.current = [\n        ...st.settled,\n        ...runPoints(st.anchor, tip, pressure)\n      ];\n      queuePreview();\n      return;", "queuePreview();\n      return;"], ["    const last = pts[pts.length - 1];\n    if (last && Math.hypot(x - last[0], y - last[1]) < 1.1) return;\n    pointsRef.current = [...pts, [x, y, pressure]];\n    setCurrent(pointsRef.current);\n  };", "    const last = pts[pts.length - 1];\n    if (last && Math.hypot(x - last[0], y - last[1]) < 1.1) return;\n    pointsRef.current = [...pts, [x, y, pressure]];\n    queuePreview();\n  };", "pointsRef.current = [...pts, [x, y, pressure]];\n    queuePreview();"], ["  const endGesture = (e) => {\n    if (e && e.pointerId !== activePointer.current) return;\n    activePointer.current = null;", "  const endGesture = (e) => {\n    if (e && e.pointerId !== activePointer.current) return;\n    if (previewRaf.current !== null) {\n      cancelAnimationFrame(previewRaf.current);\n      previewRaf.current = null;\n    }\n    unlockWindow();\n    activePointer.current = null;", "unlockWindow();\n    activePointer.current = null;"], ["      onPointerLeave: (e) => {\n        setHover(null);\n        endGesture(e);\n      },", "      onPointerLeave: (e) => {\n        setHover(null);\n        // A stroke must not end just because the pointer crossed the canvas\n        // edge \u2014 the window-level listeners track it until pointerup/cancel,\n        // so leaving mid-stroke keeps drawing instead of committing a stub.\n        if (!drawingNow.current) endGesture(e);\n      },", "if (!drawingNow.current) endGesture(e);"], ["  const last = smooth[smooth.length - 1];", "  // The smoothing is an exponential moving average, so its terminal value\n  // lags the raw last point; with sparse input (fast flicks, coalesced\n  // events) the stroke would end short of the final finger position. Pin\n  // the tail to the actual last point.\n  smooth[smooth.length - 1] = points[points.length - 1];\n  const last = smooth[smooth.length - 1];", "smooth[smooth.length - 1] = points[points.length - 1];"], ["var MIN_RADIUS2 = 3.5;", "var MIN_RADIUS2 = 5;", "var MIN_RADIUS2 = 5;"], ["  const stroke = onDark ? \"rgba(255,255,255,0.78)\" : \"rgba(0,0,0,0.62)\";", "  const stroke = onDark ? \"rgba(255,255,255,0.78)\" : \"rgba(0,0,0,0.9)\";", "\"rgba(0,0,0,0.9)\""], ["          fill: onDark ? \"rgba(255,255,255,0.06)\" : \"rgba(0,0,0,0.05)\",\n          stroke,\n          strokeWidth: hair\n        }\n      ),", "          fill: onDark ? \"rgba(255,255,255,0.06)\" : \"rgba(0,0,0,0.05)\",\n          stroke,\n          strokeWidth: hair * 1.5\n        }\n      ),", "fill: onDark ? \"rgba(255,255,255,0.06)\" : \"rgba(0,0,0,0.05)\",\n          stroke,\n          strokeWidth: hair * 1.5"], ["        fill: \"none\",\n        stroke,\n        strokeWidth: hair\n      }\n    )\n  ] });\n}", "        fill: \"none\",\n        stroke,\n        strokeWidth: hair * 1.5\n      }\n    )\n  ] });\n}", "fill: \"none\",\n        stroke,\n        strokeWidth: hair * 1.5"]],
  "index.cjs": [["  const last = smooth[smooth.length - 1];", "  // The smoothing is an exponential moving average, so its terminal value\n  // lags the raw last point; with sparse input (fast flicks, coalesced\n  // events) the stroke would end short of the final finger position. Pin\n  // the tail to the actual last point.\n  smooth[smooth.length - 1] = points[points.length - 1];\n  const last = smooth[smooth.length - 1];", "smooth[smooth.length - 1] = points[points.length - 1];"]],
}

export function sha256(source) {
  return createHash("sha256").update(source).digest("hex")
}

/**
 * Check the package and lockfile before touching generated dependency output.
 * The lock integrity is the upstream tarball checksum; the per-file hashes
 * below additionally detect a changed build after the patch has been applied.
 */
export function assertDrawesomeContract({ rootPackage, installedPackage, lockText }) {
  if (rootPackage?.dependencies?.drawesome !== DRAWESOME_VERSION) {
    throw new Error(`[patch-drawesome] package.json must pin drawesome to ${DRAWESOME_VERSION}`)
  }
  if (installedPackage?.version !== DRAWESOME_VERSION) {
    throw new Error(`[patch-drawesome] expected drawesome ${DRAWESOME_VERSION}, found ${installedPackage?.version ?? "missing"}`)
  }
  const lockEntry = `"drawesome": ["drawesome@${DRAWESOME_VERSION}"`
  if (!lockText.includes(lockEntry) || !lockText.includes(DRAWESOME_INTEGRITY)) {
    throw new Error(`[patch-drawesome] bun.lock does not contain the pinned ${DRAWESOME_VERSION} tarball integrity`)
  }
}

function patchFile(file, source) {
  const edits = EDITS[file]
  if (!edits) throw new Error(`[patch-drawesome] no patch definition for ${file}`)
  if (edits.every(([, , marker]) => source.includes(marker))) {
    if (sha256(source) !== PATCHED_SHA256[file]) {
      throw new Error(`[patch-drawesome] ${file} has patch markers but an unexpected checksum`)
    }
    return { source, changed: false }
  }

  let patched = source
  for (const [find, replace, marker] of edits) {
    if (patched.includes(marker)) continue // already applied
    if (patched.split(find).length - 1 !== 1) {
      throw new Error("[patch-drawesome] expected pristine text in " + file + " not found exactly once — has drawesome been upgraded? Re-run after reviewing " + file)
    }
    patched = patched.replace(find, replace)
  }
  if (sha256(patched) !== PATCHED_SHA256[file]) {
    throw new Error(`[patch-drawesome] ${file} patch produced an unexpected checksum`)
  }
  return { source: patched, changed: patched !== source }
}

export function applyPatch() {
  try {
    const rootPackage = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
    const installedPackage = JSON.parse(readFileSync(join(ROOT, "node_modules", "drawesome", "package.json"), "utf8"))
    const lockText = readFileSync(join(ROOT, "bun.lock"), "utf8")
    assertDrawesomeContract({ rootPackage, installedPackage, lockText })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    return
  }

  const staged = []
  try {
    for (const file of Object.keys(EDITS)) {
      const path = join(DIST, file)
      const source = readFileSync(path, "utf8")
      const result = patchFile(file, source)
      if (result.changed) staged.push({ file, path, source: result.source })
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error("[patch-drawesome] aborting; nothing was written")
    process.exitCode = 1
    return
  }

  for (const { file, path, source } of staged) {
    writeFileSync(path, source)
    console.log("[patch-drawesome] patched " + file)
  }
  console.log("[patch-drawesome] drawesome hotfix in place")
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) applyPatch()
