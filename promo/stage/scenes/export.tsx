import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Segmented } from "@/vendor/stageshow/kit/controls/Segmented"
import { Button } from "@/vendor/stageshow/kit/controls/Button"
import { Roll } from "@/vendor/stageshow/kit/motion/Roll"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import { Bar } from "@/vendor/stageshow/kit/window"
import { Check, DownloadSimple } from "@phosphor-icons/react"
import { ChartBlock } from "./chart-block"
import { H, W } from "./shared"

// Export. The finished page sits over the export panel; switching A4 to
// Letter reflows the page in place, Download confirms on its own button and
// the file is saved, made on this device.
// Real strings: the page's title and heading, the two settings and their
// options, the button, the toast.

type S = { size: number; format: number; saved: boolean; toast: boolean }
const initial: S = { size: 0, format: 0, saved: false, toast: false }

async function script(a: Act<S>) {
  await a.wait(150)
  await a.click("size-letter")
  await a.set({ size: 1 })
  await a.wait(650)
  await a.click("download")
  await a.set({ saved: true, toast: true })
  a.mark("saved")
  await a.wait(2000)
}

export function ExportScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b" cursor={{ at: { x: 300, y: 330 }, style: "real", ripple: true, idle: false }}>
      {(s) => (
        <>
          <div className="pm-ex-stage">
            <div className="pm-ex-page" data-size={s.size ? "letter" : "a4"}>
              <div className="pm-ex-title">On Noisy Sorting</div>
              <div className="pm-ex-author">Your name · 2027</div>
              <div className="pm-tex-h">3&ensp;Results</div>
              <div className="pm-lines pm-tex-lines">
                <Bar w="96%" h={5} r={2.5} tone={2} />
                <Bar w="90%" h={5} r={2.5} tone={2} />
                <Bar w="72%" h={5} r={2.5} tone={2} />
              </div>
              <div className="pm-ex-fig">
                <ChartBlock mode="bar" />
              </div>
              <div className="pm-lines pm-tex-lines">
                <Bar w="94%" h={5} r={2.5} tone={2} />
                <Bar w="88%" h={5} r={2.5} tone={2} />
              </div>
              <div className="pm-ex-folio">12</div>
            </div>
            <div className="pm-ex-size">
              <Roll>{s.size ? "US Letter · 8.5 × 11 in" : "A4 · 210 × 297 mm"}</Roll>
            </div>
          </div>

          <div className="pm-ex-panel pm-card">
            <div className="pm-ex-row">
              <span>Format</span>
              <Segmented className="pm-seg" items={["PDF", "Word"]} value={s.format} targets={["fmt-pdf", "fmt-word"]} cursor="pointer" />
            </div>
            <div className="pm-ex-row">
              <span>Paper</span>
              <Segmented className="pm-seg" items={["A4", "Letter"]} value={s.size} targets={["size-a4", "size-letter"]} cursor="pointer" />
            </div>
            <Button variant="primary" size="large" className="pm-ex-btn" data-target="download" icon={s.saved ? <Check size={15} weight="bold" /> : <DownloadSimple size={15} weight="bold" />}>
              {s.saved ? "Downloaded" : "Download PDF"}
            </Button>
          </div>

          <div className="pm-toast pm-ex-toast">
            <Toast show={s.toast}>thesis.pdf saved · made on this device</Toast>
          </div>
        </>
      )}
    </Stage>
  )
}
