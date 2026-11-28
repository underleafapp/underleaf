import { Easing } from "remotion"
import config from "../scenes.json"

export const FPS = 30
export const WIDTH = 1080
export const HEIGHT = 1920

/** The kit's curves (stageshow kit/ease.ts), for motion driven by the frame. */
export const ease = {
  house: Easing.bezier(0.2, 0, 0, 1),
  out: Easing.bezier(0.16, 1, 0.3, 1),
  inOut: Easing.bezier(0.45, 0, 0.25, 1),
  in: Easing.bezier(0.4, 0, 1, 1),
  draw: Easing.bezier(0.6, 0, 0.3, 1),
}

/** Recorded frames per scene (scripts/record.mjs films exactly these). */
export const CLIP_FRAMES = Object.fromEntries(Object.entries(config.scenes).map(([k, s]) => [k, Math.round(s * config.fps)])) as Record<keyof typeof config.scenes, number>

/** Cross-overlap between consecutive beats. */
export const OVERLAP = 12

const HOOK = 84
export type SceneName = keyof typeof config.scenes
const order = Object.keys(config.scenes) as SceneName[]
const END = 84

/** The story's beats, back to back with a small overlap; the end card fills the rest. */
export const BEATS = (() => {
  let at = HOOK - OVERLAP
  const scenes = order.map((name) => {
    const beat = { name, from: at, dur: CLIP_FRAMES[name] }
    at += CLIP_FRAMES[name] - OVERLAP
    return beat
  })
  return { hook: { from: 0, dur: HOOK }, scenes, end: { from: at, dur: END } }
})()

export const DURATION = BEATS.end.from + BEATS.end.dur
