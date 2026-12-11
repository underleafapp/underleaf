import { installVirtualClock } from "@/vendor/stageshow/kit/clock"

// Each scene is filmed frame by frame: the recorder (scripts/record.mjs)
// steps this virtual clock by exactly one video frame and screenshots, so
// every render of a scene is identical and lands on the video's 30 fps grid.
// Without ?record the page plays in real time for previewing.
const params = new URLSearchParams(location.search)
if (params.has("record")) installVirtualClock({ fps: 30, epoch: Date.UTC(2026, 10, 6, 14, 41) })

async function boot() {
  await import("@fontsource-variable/geist")
  await import("@fontsource-variable/geist-mono")
  await import("@fontsource-variable/eb-garamond")
  await import("@fontsource/caveat/600.css")
  await import("./scenes/scenes.css")
  await document.fonts.load('16px "Geist Variable"')
  await document.fonts.load('16px "Geist Mono Variable"')
  await document.fonts.load('16px "EB Garamond Variable"')
  await document.fonts.load('italic 16px "EB Garamond Variable"')
  await document.fonts.load('600 16px "Caveat"')
  const { mount } = await import("./scenes")
  mount(params.get("scene") ?? "agent")
}

void boot()
