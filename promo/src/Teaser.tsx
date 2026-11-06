import { useEffect, useState, type CSSProperties } from "react"
import { AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion"
import "@fontsource-variable/geist"
import "@fontsource-variable/eb-garamond"
import "@fontsource/caveat/600.css"
import { DoodleAvatar } from "../stage/scenes/doodle-avatar"
import { Doodle, DoodleDefs, Scrawl } from "./doodles"
import { BEATS, OVERLAP, ease, type SceneName } from "./timing"

// A 30 s, 9:16 story. The product beats are stageshow scenes filmed frame by
// frame (stage/scenes, scripts/record.mjs); this composition sequences them,
// sets the type and draws the doodles. Light only, the landing's look.

const INK = "#2b2b2b"
const SERIF = '"EB Garamond Variable", Georgia, serif'
const SANS = '"Geist Variable", system-ui, sans-serif'

const LOGO_MASK = "radial-gradient(closest-side, black 78%, transparent 100%)"

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const

const CAPTIONS: Record<SceneName, { title: string; note: string; mark?: string }> = {
  agent: { title: "Ask for it. It's written.", note: "your agent drafts whole sections", mark: "written." },
  blocks: { title: "Charts in a keystroke.", note: "drawings and diagrams too", mark: "keystroke." },
  preview: { title: "Looks finished as you go.", note: "the PDF updates while you write", mark: "finished" },
  together: { title: "Write together.", note: "your team and your agents, one doc", mark: "together." },
  history: { title: "Undo anything.", note: "every version, one tap away", mark: "anything." },
}

/** Clip placement: the stage is 440 × 660 filmed at 2.25x, shown at 0.88. */
const CLIP = { scale: 0.88, w: 990, h: 1485, top: 438 }

function useFonts() {
  const [handle] = useState(() => delayRender("fonts"))
  useEffect(() => {
    Promise.all([
      document.fonts.load(`400 80px ${SERIF}`),
      document.fonts.load(`italic 400 80px ${SERIF}`),
      document.fonts.load(`600 60px Caveat`),
      document.fonts.load(`500 30px ${SANS}`),
    ]).then(() => continueRender(handle))
  }, [handle])
}

export function Teaser() {
  useFonts()
  return (
    <AbsoluteFill style={{ background: "#ffffff", fontFamily: SANS, color: INK }}>
      <DoodleDefs />
      {/* Synthesized by scripts/music.py; the end card lands on its downbeat */}
      <Audio src={staticFile("music.wav")} />
      <Ambient />
      <Sequence from={BEATS.hook.from} durationInFrames={BEATS.hook.dur}>
        <Hook dur={BEATS.hook.dur} />
      </Sequence>
      {BEATS.scenes.map((beat, i) => (
        <Sequence key={beat.name} from={beat.from} durationInFrames={beat.dur}>
          <Beat name={beat.name} dur={beat.dur} index={i} />
        </Sequence>
      ))}
      <Sequence from={BEATS.end.from} durationInFrames={BEATS.end.dur}>
        <End />
      </Sequence>
    </AbsoluteFill>
  )
}

/** Doodles in the margins that stay through the story, floating. */
function Ambient() {
  const frame = useCurrentFrame()
  const fadeForEnd = interpolate(frame, [BEATS.end.from, BEATS.end.from + 12], [1, 0], clamp)
  return (
    <AbsoluteFill style={{ opacity: fadeForEnd, color: INK }}>
      <Doodle kind="star" at={70} float={1} style={{ left: 34, top: 520, width: 48, opacity: 0.5 }} />
      <Doodle kind="spiral" at={90} float={2} style={{ right: 26, top: 980, width: 56, opacity: 0.45 }} />
      <Doodle kind="dots" at={100} float={3} style={{ left: 30, top: 1300, width: 54, opacity: 0.45 }} />
      <Doodle kind="squiggle" at={110} float={4} style={{ left: 150, top: 1790, width: 170, opacity: 0.4, rotate: "-4deg" }} />
      <Doodle kind="zigzag" at={120} float={5} style={{ right: 140, top: 1810, width: 130, opacity: 0.4, rotate: "3deg" }} />
      <Doodle kind="heart" at={130} float={0} style={{ right: 40, top: 640, width: 38, opacity: 0.45, rotate: "12deg" }} />
    </AbsoluteFill>
  )
}

function Words({ text, at, size, mark, style, gap = 2 }: { text: string; at: number; size: number; mark?: string; style?: CSSProperties; gap?: number }) {
  const frame = useCurrentFrame()
  const words = text.split(" ")
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: size * 0.26, fontFamily: SERIF, fontSize: size, lineHeight: 1.08, letterSpacing: "-0.01em", ...style }}>
      {words.map((w, i) => {
        const t = interpolate(frame, [at + i * gap, at + i * gap + 14], [0, 1], { ...clamp, easing: ease.out })
        return (
          <span key={i} style={{ position: "relative", display: "inline-block", opacity: t, translate: `0 ${(1 - t) * size * 0.5}px`, filter: `blur(${(1 - t) * 8}px)` }}>
            {w}
            {mark === w && <Doodle kind="underline" at={at + words.length * gap + 8} dur={12} width={4} style={{ left: "-3%", bottom: -size * 0.12, width: "106%", height: size * 0.26, opacity: 0.75 }} />}
          </span>
        )
      })}
    </div>
  )
}

function Hook({ dur }: { dur: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 160, mass: 0.7 } })
  const exit = interpolate(frame, [dur - 16, dur], [0, 1], { ...clamp, easing: ease.in })
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: 1 - exit, translate: `0 ${-exit * 140}px`, scale: String(1 - exit * 0.04) }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 34, marginTop: -120 }}>
        <Img src={staticFile("logo.webp")} style={{ width: 230, height: 230, scale: String(0.6 + pop * 0.4), opacity: Math.min(1, pop * 1.4), rotate: `${(1 - pop) * -14}deg`, maskImage: LOGO_MASK, filter: "brightness(1.05)" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 14, opacity: interpolate(frame, [6, 16], [0, 1], clamp), translate: `0 ${interpolate(frame, [6, 18], [16, 0], { ...clamp, easing: ease.out })}px` }}>
          <Doodle kind="star" at={8} dur={12} style={{ position: "relative", width: 36, height: 36, rotate: "-12deg" }} />
          <Scrawl style={{ fontSize: 50 }}>a document workspace for you and your agents</Scrawl>
        </div>
        <Words text="Write better documents." at={12} size={104} />
        <Words text="Make them look finished." at={22} size={104} mark="finished." />
      </div>
      <Doodle kind="squiggle" at={20} float={1} style={{ left: 90, top: 330, width: 170, opacity: 0.45, rotate: "-6deg" }} />
      <Doodle kind="spiral" at={28} float={2} style={{ right: 80, top: 360, width: 80, opacity: 0.45 }} />
      <Doodle kind="arrow-down" at={44} dur={14} style={{ left: "50%", bottom: 230, width: 70, marginLeft: -35, opacity: 0.55 }} />
      <Peeker name="Ana" note="thesis due fri!" at={30} style={{ left: 90, bottom: 380 }} tilt={-6} />
      <Peeker name="Ravi" note="no more \begin{…}" at={36} style={{ right: 70, bottom: 420 }} tilt={6} />
    </AbsoluteFill>
  )
}

function Peeker({ name, note, at, style, tilt }: { name: string; note: string; at: number; style: CSSProperties; tilt: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const p = spring({ frame: frame - at, fps, config: { damping: 12, stiffness: 170, mass: 0.6 } })
  const bob = Math.sin((frame + at) / 22) * 6
  return (
    <div style={{ position: "absolute", display: "flex", flexDirection: "column", alignItems: "center", gap: 6, opacity: Math.min(1, p * 1.5), scale: String(0.5 + p * 0.5), translate: `0 ${bob}px`, ...style }}>
      <div style={{ rotate: `${tilt}deg` }}>
        <DoodleAvatar name={name} size={120} />
      </div>
      <Scrawl style={{ fontSize: 44, color: "rgb(43 43 43 / 0.6)" }}>{note}</Scrawl>
    </div>
  )
}

function Beat({ name, dur, index }: { name: SceneName; dur: number; index: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const cap = CAPTIONS[name]
  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 120, mass: 0.8 } })
  const exit = interpolate(frame, [dur - OVERLAP - 2, dur], [0, 1], { ...clamp, easing: ease.in })
  const clipFrame = Math.min(frame, dur - 1)
  const tilt = (index % 2 ? 1 : -1) * 2.2
  const noteIn = interpolate(frame, [10, 22], [0, 1], { ...clamp, easing: ease.out })
  return (
    <AbsoluteFill>
      {/* Caption */}
      <div style={{ position: "absolute", top: 236, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, opacity: 1 - exit, translate: `0 ${-exit * 60}px` }}>
        <Words text={cap.title} at={2} size={cap.title.length > 22 ? 76 : 90} mark={cap.mark} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, opacity: noteIn, translate: `0 ${(1 - noteIn) * 14}px`, rotate: "-1.5deg" }}>
          <Scrawl style={{ fontSize: 46 }}>{cap.note}</Scrawl>
          <Doodle kind="arrow" at={16} dur={10} style={{ position: "relative", width: 70, height: 40, rotate: "18deg", opacity: 0.6 }} />
        </div>
      </div>
      {/* The filmed scene */}
      <div
        style={{
          position: "absolute",
          top: CLIP.top,
          left: (1080 - CLIP.w * CLIP.scale) / 2,
          width: CLIP.w * CLIP.scale,
          height: CLIP.h * CLIP.scale,
          opacity: Math.min(1, enter * 2) * (1 - exit),
          translate: `0 ${(1 - enter) * 260 - exit * 120}px`,
          rotate: `${(1 - enter) * tilt}deg`,
          scale: String(1 - exit * 0.05),
          maskImage: "linear-gradient(to bottom, black 94.5%, transparent 100%)",
        }}
      >
        <Img src={staticFile(`clips/${name}/${String(clipFrame).padStart(4, "0")}.png`)} style={{ width: "100%", height: "100%" }} />
      </div>
    </AbsoluteFill>
  )
}

function End() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const s = (at: number, stiff = 150) => spring({ frame: frame - at, fps, config: { damping: 13, stiffness: stiff, mass: 0.7 } })
  const logo = s(4)
  const word = interpolate(frame, [10, 24], [0, 1], { ...clamp, easing: ease.out })
  const jan = s(20, 120)
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: -80 }}>
        <Img src={staticFile("logo.webp")} style={{ width: 210, height: 210, scale: String(0.5 + logo * 0.5), opacity: Math.min(1, logo * 1.5), rotate: `${(1 - logo) * 18}deg`, maskImage: LOGO_MASK, filter: "brightness(1.05)" }} />
        <div style={{ marginTop: 18, fontFamily: SERIF, fontSize: 150, lineHeight: 1, letterSpacing: "-0.015em", opacity: word, translate: `0 ${(1 - word) * 40}px`, filter: `blur(${(1 - word) * 8}px)` }}>Underleaf</div>
        <div style={{ position: "relative", marginTop: 40, rotate: "-4deg", scale: String(0.6 + jan * 0.4), opacity: Math.min(1, jan * 1.6) }}>
          <Scrawl style={{ fontSize: 128, color: INK }}>dropping in Jan</Scrawl>
          <Doodle kind="underline" at={34} dur={14} width={5} style={{ left: "-2%", bottom: -34, width: "104%", height: 34, opacity: 0.8 }} />
          <Doodle kind="burst" at={40} dur={10} style={{ right: -92, top: -64, width: 84, opacity: 0.75 }} />
          <Doodle kind="star" at={44} dur={12} style={{ left: -82, top: -40, width: 56, opacity: 0.6, rotate: "-14deg" }} />
        </div>
      </div>
      <Peeker name="Maya" note="" at={26} style={{ left: 100, top: 360 }} tilt={-8} />
      <Peeker name="Ravi" note="" at={30} style={{ right: 96, top: 420 }} tilt={7} />
      <Peeker name="Agent" note="" at={34} style={{ left: 150, bottom: 380 }} tilt={5} />
      <Peeker name="Ana" note="" at={38} style={{ right: 150, bottom: 340 }} tilt={-5} />
      <div style={{ position: "absolute", bottom: 300, fontSize: 36, fontWeight: 500, color: "rgb(43 43 43 / 0.55)", opacity: interpolate(frame, [44, 56], [0, 1], clamp) }}>underleaf.xyz</div>
      <Doodle kind="squiggle" at={8} style={{ left: 120, top: 1520, width: 170, opacity: 0.4, rotate: "-5deg" }} />
      <Doodle kind="spiral" at={14} style={{ right: 120, top: 1500, width: 70, opacity: 0.4 }} />
    </AbsoluteFill>
  )
}

